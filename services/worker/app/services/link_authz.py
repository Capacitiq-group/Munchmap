"""
Restaurant-scoped authorization for write endpoints.

A PocketBase-authenticated user may only create ordering links for a
restaurant they actually belong to. Membership lives in the
restaurant_members collection (relations: user + restaurant), so this
check is a single cheap PocketBase read with per_page=1.

Platform service auth (the shared secret) bypasses this check entirely:
services/api is trusted to have done its own authorization before
calling the worker.
"""
from __future__ import annotations

from fastapi import HTTPException

from app.pocketbase_client import PocketBaseClient


async def ensure_restaurant_access(
    pocketbase: PocketBaseClient,
    user_id: str | None,
    restaurant_id: str,
) -> None:
    """
    Raises HTTPException 403 unless `user_id` is a member of
    `restaurant_id`. Called before every restaurant-scoped write made
    with a user token.
    """
    if not user_id:
        # A user token should always carry an identity; refuse rather
        # than widen access if PocketBase didn't return one.
        raise HTTPException(status_code=403, detail="user identity required for restaurant-scoped writes")

    members = await pocketbase.list_records(
        "restaurant_members",
        filter_query=f'user = "{user_id}" && restaurant = "{restaurant_id}"',
        per_page=1,
    )
    if not members:
        raise HTTPException(status_code=403, detail="user is not a member of this restaurant")
