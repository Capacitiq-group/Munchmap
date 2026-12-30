"""
The MunchMap worker service. Deliberately small surface area:

  POST /links              create a short link (auth required)
  GET  /r/{code}           public redirect (this is what stickers/short
                            links actually point at)
  POST /qr                 generate a QR PNG for a short link code
                            (auth required)
  POST /webhooks/paystack   Paystack's webhook receiver
  GET  /health             liveness probe

The web apps never generate QR codes or short links themselves - both
only ever happen through this service. Payment reconciliation (orders,
refunds, credits) lives in services/api; this worker only logs the
verified payment events that arrive on its webhook.
"""
from __future__ import annotations

import logging

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import RedirectResponse

from app.auth_dependency import AuthContext, UserAuthenticator, require_user_auth
from app.config import get_settings
from app.pocketbase_client import PocketBaseClient
from app.paystack_client import PaystackClient
from app.services.email_service import EmailService
from app.services.link_authz import ensure_restaurant_access
from app.services.link_logic import LinkCreationRequest, LinkType
from app.services.link_service import LinkService, LinkServiceError
from app.services.qr_service import generate_qr_png

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("munchmap.worker")

app = FastAPI(title="MunchMap Worker", version="1.0.0")

settings = get_settings()
_pb = PocketBaseClient(settings)
_paystack = PaystackClient(settings)
_email = EmailService(settings)
_links = LinkService(settings, _pb)
_auth = UserAuthenticator(settings)

# One shared authenticator (httpx client + token validation cache) for
# every request that goes through require_user_auth.
app.state.worker_auth = _auth


@app.on_event("shutdown")
async def shutdown() -> None:
    await _pb.close()
    await _auth.aclose()
    await _email.close()


# ---- short links ----

@app.post("/links")
async def create_link(payload: dict, auth: AuthContext = Depends(require_user_auth)) -> dict:
    """
    Expected payload:
    {
        "link_type": "restaurant_ordering" | "order_collection",
        "target_url": "https://...",
        "restaurant_id": "..."   (required if link_type is restaurant_ordering)
        "order_id": "..."        (required if link_type is order_collection)
    }

    Auth: platform service token, or a PocketBase user token. A user may
    only create restaurant_ordering links for a restaurant they are a
    member of (checked against PocketBase restaurant_members); the
    platform service may write links for any restaurant.
    """
    try:
        link_type = LinkType(payload["link_type"])
    except (KeyError, ValueError):
        raise HTTPException(status_code=400, detail="invalid or missing link_type")

    restaurant_id = payload.get("restaurant_id")

    # Ownership check runs before anything else, so a non-member can't
    # probe link validation errors for restaurants they don't belong to.
    if link_type is LinkType.RESTAURANT_ORDERING and restaurant_id and auth.kind == "user":
        await ensure_restaurant_access(_pb, auth.user_id, restaurant_id)

    request = LinkCreationRequest(
        link_type=link_type,
        target_url=payload.get("target_url", ""),
        restaurant_id=restaurant_id,
        order_id=payload.get("order_id"),
    )

    try:
        result = await _links.create_short_link(request)
    except LinkServiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return result


@app.get("/r/{code}")
async def resolve_link(code: str):
    """Public redirect endpoint - this is the actual URL printed on
    stickers, table cards, and encoded into QR codes."""
    target_url = await _links.resolve(code)
    if target_url is None:
        raise HTTPException(status_code=404, detail="link not found")
    return RedirectResponse(url=target_url, status_code=302)


# ---- QR codes ----

@app.post("/qr")
async def create_qr(payload: dict, auth: AuthContext = Depends(require_user_auth)) -> Response:
    """
    Expected payload: {"data": "https://mm.synkra.co.za/r/a7k2m9"}

    Auth: platform service token, or a PocketBase user token.

    Returns the PNG image directly. If the caller wants this persisted
    to the qr_codes collection with a stable URL rather than regenerated
    on every request, that's a small addition here once the main build's
    file-storage approach for PocketBase is confirmed - deliberately not
    guessing at that yet.
    """
    data = payload.get("data")
    if not data:
        raise HTTPException(status_code=400, detail="missing 'data' field")

    png_bytes = generate_qr_png(data)
    return Response(content=png_bytes, media_type="image/png")


# ---- Paystack webhook ----

@app.post("/webhooks/paystack")
async def paystack_webhook(request: Request) -> dict:
    raw_body = await request.body()
    signature = request.headers.get("x-paystack-signature", "")

    if not _paystack.verify_webhook_signature(raw_body, signature):
        logger.warning("Rejected Paystack webhook with invalid signature.")
        raise HTTPException(status_code=401, detail="invalid signature")

    event = await request.json()
    event_type = event.get("event")
    logger.info("Received verified Paystack webhook: %s", event_type)

    # NOTE: payment reconciliation (orders, refunds, Munch Credits) lives
    # in services/api. This worker does not touch payment state - it only
    # logs the verified events that arrive here so nothing silently
    # disappears if Paystack routes an event to this URL.
    if event_type in ("charge.success", "refund.processed"):
        reference = event.get("data", {}).get("reference")
        logger.info(
            "Verified Paystack %s (reference=%s) logged for services/api reconciliation.",
            event_type,
            reference,
        )

    return {"received": True}


@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}
