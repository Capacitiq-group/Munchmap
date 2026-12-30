"""
Tests for app/services/link_authz.py (ensure_restaurant_access).

PocketBase is faked with respx - including the superuser auth call the
client makes lazily on its first request.
"""
import httpx
import pytest
import respx
from fastapi import HTTPException

from app.config import Settings
from app.pocketbase_client import PocketBaseClient
from app.services.link_authz import ensure_restaurant_access

PB_URL = "https://pb.example"
SUPERUSER_AUTH_URL = f"{PB_URL}/api/collections/_superusers/auth-with-password"
MEMBERS_URL = f"{PB_URL}/api/collections/restaurant_members/records"


def make_settings() -> Settings:
    return Settings(
        pocketbase_url=PB_URL,
        pocketbase_admin_email="worker@synkra.co.za",
        pocketbase_admin_password="not-a-real-password",
        paystack_secret_key="sk_test_dummy",
        paystack_webhook_secret="whsec_dummy",
        resend_api_key="re_dummy",
    )


def make_pb() -> PocketBaseClient:
    return PocketBaseClient(make_settings())


@respx.mock
async def test_user_who_is_a_member_passes():
    respx.post(SUPERUSER_AUTH_URL).mock(
        return_value=httpx.Response(200, json={"token": "pb-superuser-token"})
    )
    members_route = respx.get(MEMBERS_URL).mock(
        return_value=httpx.Response(
            200,
            json={"items": [{"id": "member_1", "user": "user_1", "restaurant": "rest_1"}]},
        )
    )

    pb = make_pb()
    await ensure_restaurant_access(pb, "user_1", "rest_1")  # must not raise
    await pb.close()

    # Membership is checked with one filter containing both user and restaurant
    sent_filter = members_route.calls.last.request.url.params["filter"]
    assert 'user = "user_1"' in sent_filter
    assert 'restaurant = "rest_1"' in sent_filter


@respx.mock
async def test_non_member_is_rejected_with_403():
    respx.post(SUPERUSER_AUTH_URL).mock(
        return_value=httpx.Response(200, json={"token": "pb-superuser-token"})
    )
    respx.get(MEMBERS_URL).mock(return_value=httpx.Response(200, json={"items": []}))

    pb = make_pb()
    with pytest.raises(HTTPException) as exc_info:
        await ensure_restaurant_access(pb, "user_2", "rest_1")
    await pb.close()

    assert exc_info.value.status_code == 403


async def test_missing_user_identity_is_rejected_without_touching_pocketbase():
    # No respx.mock here on purpose: any PocketBase traffic would fail the
    # test, proving the check refuses to even ask PocketBase without a
    # user identity to filter on.
    pb = make_pb()
    with pytest.raises(HTTPException) as exc_info:
        await ensure_restaurant_access(pb, None, "rest_1")
    await pb.close()

    assert exc_info.value.status_code == 403


if __name__ == "__main__":
    import pytest
    raise SystemExit(pytest.main([__file__, "-v"]))
