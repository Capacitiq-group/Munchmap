"""
Tests for app/auth_dependency.py (require_user_auth).

All PocketBase traffic is faked with respx - these tests check what the
dependency *does* with PocketBase's answers, not that PocketBase works.
"""
import httpx
import respx
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.auth_dependency import AuthContext, UserAuthenticator, require_user_auth
from app.config import Settings

PB_URL = "https://pb.example"
AUTH_REFRESH_URL = f"{PB_URL}/api/collections/users/auth-refresh"

USER_TOKEN = "pb-user-token-abc123"
OTHER_USER_TOKEN = "pb-user-token-xyz789"
SHARED_SECRET = "platform-service-secret"


def make_settings(worker_shared_secret: str = "") -> Settings:
    return Settings(
        pocketbase_url=PB_URL,
        pocketbase_admin_email="worker@synkra.co.za",
        pocketbase_admin_password="not-a-real-password",
        paystack_secret_key="sk_test_dummy",
        paystack_webhook_secret="whsec_dummy",
        resend_api_key="re_dummy",
        worker_shared_secret=worker_shared_secret,
    )


def make_app(settings: Settings) -> FastAPI:
    """Minimal app exercising the real dependency - same shape as the
    protected endpoints in app.main, without the PocketBase I/O."""
    app = FastAPI()
    app.state.worker_auth = UserAuthenticator(settings=settings)

    @app.post("/protected")
    async def protected(auth: AuthContext = Depends(require_user_auth)) -> dict:
        return {"kind": auth.kind, "user_id": auth.user_id}

    return app


def post_token(client: TestClient, authorization_header: str | None):
    headers = {"Authorization": authorization_header} if authorization_header is not None else {}
    return client.post("/protected", headers=headers)


@respx.mock
def test_missing_authorization_header_is_401():
    app = make_app(make_settings())
    with TestClient(app) as client:
        response = post_token(client, None)
    assert response.status_code == 401


@respx.mock
def test_malformed_authorization_header_is_401():
    # No Bearer scheme at all, bare "Bearer", and "Bearer" with an empty token
    # are all rejected before anything is sent to PocketBase.
    for header in ("Basic dXNlcjpwYXNz", "Token abc123", "Bearer", "Bearer   "):
        app = make_app(make_settings())
        with TestClient(app) as client:
            response = post_token(client, header)
        assert response.status_code == 401, header


@respx.mock
def test_shared_secret_authenticates_as_platform_service():
    # No auth-refresh route registered on purpose: the shared secret must
    # authenticate without any PocketBase round-trip.
    app = make_app(make_settings(worker_shared_secret=SHARED_SECRET))
    with TestClient(app) as client:
        response = post_token(client, f"Bearer {SHARED_SECRET}")
    assert response.status_code == 200
    assert response.json() == {"kind": "service", "user_id": None}


@respx.mock
def test_valid_user_token_authenticates_and_is_cached():
    route = respx.post(AUTH_REFRESH_URL).mock(
        return_value=httpx.Response(200, json={"token": "refreshed-token", "record": {"id": "user_1"}})
    )
    app = make_app(make_settings())
    with TestClient(app) as client:
        first = post_token(client, f"Bearer {USER_TOKEN}")
        second = post_token(client, f"Bearer {USER_TOKEN}")

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json() == {"kind": "user", "user_id": "user_1"}
    assert second.json() == {"kind": "user", "user_id": "user_1"}
    # Exactly one PocketBase call even though the endpoint was hit twice
    # within the cache TTL - the second request was served from memory.
    assert route.call_count == 1


@respx.mock
def test_different_user_tokens_each_get_validated():
    # The cache is keyed by token hash - two different tokens must not
    # collide into one cached result.
    route = respx.post(AUTH_REFRESH_URL).mock(
        return_value=httpx.Response(200, json={"token": "refreshed-token", "record": {"id": "user_2"}})
    )
    app = make_app(make_settings())
    with TestClient(app) as client:
        assert post_token(client, f"Bearer {USER_TOKEN}").status_code == 200
        assert post_token(client, f"Bearer {OTHER_USER_TOKEN}").status_code == 200
    assert route.call_count == 2


@respx.mock
def test_invalid_user_token_is_401():
    respx.post(AUTH_REFRESH_URL).mock(
        return_value=httpx.Response(401, json={"code": 401, "message": "The request is invalid."})
    )
    app = make_app(make_settings())
    with TestClient(app) as client:
        response = post_token(client, f"Bearer {USER_TOKEN}")
    assert response.status_code == 401


@respx.mock
def test_pocketbase_403_is_reported_as_401():
    # PocketBase denying the refresh means the token is not usable, and
    # that must reach the caller as a plain authentication failure.
    respx.post(AUTH_REFRESH_URL).mock(return_value=httpx.Response(403, json={"code": 403}))
    app = make_app(make_settings())
    with TestClient(app) as client:
        response = post_token(client, f"Bearer {USER_TOKEN}")
    assert response.status_code == 401


if __name__ == "__main__":
    import pytest
    raise SystemExit(pytest.main([__file__, "-v"]))
