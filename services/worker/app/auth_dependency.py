"""
Authentication for the worker's write endpoints (POST /links, POST /qr).

Two credential kinds are accepted:

  1. Platform service auth - the Bearer token equals
     settings.worker_shared_secret. This is machine-to-machine auth for
     calls from services/api, and is trusted to write links for ANY
     restaurant (its own authorization already happened on that side).

  2. PocketBase user auth - any other token is treated as a PocketBase
     user auth token and validated by POSTing
     {pocketbase_url}/api/collections/users/auth-refresh with the raw
     token in the Authorization header. A 200 means the token is still
     valid (and quietly extends its expiry - that is exactly why
     auth-refresh is used as the validation endpoint).

Validation results are cached in-memory for 60 seconds, keyed by the
SHA-256 hash of the token, so a burst of requests with the same token
costs one PocketBase round-trip instead of one per request. Tokens are
never stored in plaintext - only their hash and the resulting identity.

GET /r/{code} stays public on purpose: customers scanning stickers and
QR codes have no account and no token.
"""
from __future__ import annotations

import hashlib
import hmac
import time
from dataclasses import dataclass
from typing import Literal

import httpx
from fastapi import Header, HTTPException, Request

from app.config import Settings, get_settings

_TOKEN_CACHE_TTL_SECONDS = 60

AuthKind = Literal["service", "user"]


@dataclass(frozen=True)
class AuthContext:
    """Who the request is acting as. kind == "service" means the platform
    shared secret was used (user_id is None); kind == "user" means the
    token was validated against PocketBase and user_id is the PocketBase
    user record id (when PocketBase returned one)."""

    kind: AuthKind
    user_id: str | None = None


class TokenValidationCache:
    """In-memory TTL cache of PocketBase token validation results, keyed
    by token hash so raw tokens never sit in memory. Only *valid* results
    are cached - a rejected token is re-checked on every request, so a
    token that PocketBase accepts a second later isn't stuck failing."""

    def __init__(self, ttl_seconds: int = _TOKEN_CACHE_TTL_SECONDS):
        self._ttl_seconds = ttl_seconds
        self._entries: dict[str, tuple[float, AuthContext]] = {}

    @staticmethod
    def _key(token: str) -> str:
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    def get(self, token: str) -> AuthContext | None:
        entry = self._entries.get(self._key(token))
        if entry is None:
            return None
        expires_at, context = entry
        if time.monotonic() >= expires_at:
            del self._entries[self._key(token)]
            return None
        return context

    def put(self, token: str, context: AuthContext) -> None:
        self._entries[self._key(token)] = (time.monotonic() + self._ttl_seconds, context)


class UserAuthenticator:
    """Authenticates Bearer tokens per the module docstring. Owns one
    httpx client and one validation cache - share a single instance
    across the whole app (main.py puts it on app.state.worker_auth)."""

    def __init__(
        self,
        settings: Settings,
        client: httpx.AsyncClient | None = None,
        cache: TokenValidationCache | None = None,
    ):
        self._settings = settings
        self._client = client or httpx.AsyncClient(timeout=10.0)
        self._cache = cache or TokenValidationCache()

    async def aclose(self) -> None:
        await self._client.aclose()

    async def authenticate(self, authorization_header: str | None) -> AuthContext:
        if not authorization_header or not authorization_header.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="missing or malformed Authorization header")

        token = authorization_header[len("Bearer ") :].strip()
        if not token:
            raise HTTPException(status_code=401, detail="missing or malformed Authorization header")

        shared_secret = self._settings.worker_shared_secret
        if shared_secret and hmac.compare_digest(token.encode("utf-8"), shared_secret.encode("utf-8")):
            # Platform service auth - no PocketBase round-trip, and the
            # restaurant-scoped ownership check in link_authz.py is
            # bypassed by design.
            return AuthContext(kind="service", user_id=None)

        cached = self._cache.get(token)
        if cached is not None:
            return cached

        context = await self._validate_with_pocketbase(token)
        self._cache.put(token, context)
        return context

    async def _validate_with_pocketbase(self, token: str) -> AuthContext:
        url = f"{self._settings.pocketbase_url.rstrip('/')}/api/collections/users/auth-refresh"
        try:
            # Raw token in the Authorization header (no "Bearer " prefix) -
            # that's what PocketBase expects on its auth endpoints.
            response = await self._client.post(url, headers={"Authorization": token})
        except httpx.HTTPError:
            # A PocketBase outage must never fail *open* and must never
            # look like a bad credential to the caller.
            raise HTTPException(status_code=502, detail="could not reach PocketBase to validate token")

        if response.status_code in (401, 403):
            raise HTTPException(status_code=401, detail="invalid or expired token")
        if response.status_code >= 400:
            raise HTTPException(status_code=502, detail="PocketBase failed to validate token")

        # auth-refresh returns {token, record}; very old PocketBase versions
        # returned the record itself. Handle both, and tolerate a missing
        # record id rather than rejecting an otherwise-valid token.
        body = response.json()
        record = body.get("record") if isinstance(body, dict) else None
        record = record if isinstance(record, dict) else body
        return AuthContext(kind="user", user_id=record.get("id"))


_shared_authenticator: UserAuthenticator | None = None


def _shared_authenticator_instance() -> UserAuthenticator:
    """Fallback for apps that never set app.state.worker_auth. Built once
    from get_settings(); main.py installs its own instance on app.state
    so the whole app shares one client and one cache."""
    global _shared_authenticator
    if _shared_authenticator is None:
        _shared_authenticator = UserAuthenticator(get_settings())
    return _shared_authenticator


async def require_user_auth(
    request: Request,
    authorization: str | None = Header(default=None),
) -> AuthContext:
    """FastAPI dependency securing the write endpoints. Attach it with
    `Depends(require_user_auth)`; the resolved AuthContext tells the
    endpoint whether it's acting as the platform service or a user."""
    authenticator = getattr(request.app.state, "worker_auth", None) or _shared_authenticator_instance()
    return await authenticator.authenticate(authorization)
