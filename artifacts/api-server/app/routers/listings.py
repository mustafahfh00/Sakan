"""Listing endpoints. The heavy logic lives in app/listings.py; these functions mostly check
who you are, check permissions, and call it.

    GET    /api/listings                     → search (Homes tab) — open to guests
    POST   /api/listings                     → post a new listing
    GET    /api/me/listings                  → my listings
    GET    /api/listings/recommended         → "Recommended for you" (Home)
    GET    /api/listings/{id}                → one listing's page — open to guests (private details hidden)
    PATCH  /api/listings/{id}                → edit (owner/admin only)
    POST   /api/listings/{id}/confirm        → "still available" (owner/admin only)
    DELETE /api/listings/{id}                → remove (owner/admin only)
"""

import logging
import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import delete, func, insert, select, update

from .. import listings
from ..dependencies import CurrentUserId, OptionalUserId, SessionDep
from ..errors import error_responses
from ..models import Listing, ListingPhoto, RoommateProfile, User
from ..profiles import active_user
from ..schemas import (
    ListingDetail,
    ListingInput,
    ListingPage,
    ListingSearchParams,
    ListingSummary,
    ListingUpdate,
    RecommendationParams,
    RecommendedListing,
)

logger = logging.getLogger("sakan")
router = APIRouter(tags=["listings"])


# SEARCH LISTINGS: the filters come from the address (?type=...&maxRent=...), checked by
# ListingSearchParams. PUBLIC: guests can browse too. A signed-in user must not be banned.
# Search results never contain private details (no phone numbers, and exact pins only
# when the owner chose to share them — see listings.public_location).
@router.get(
    "/listings",
    operation_id="searchListings",
    summary="Search active listings (open to guests)",
    responses=error_responses(400, 401, 403),
)
async def search_listings(
    params: Annotated[ListingSearchParams, Query()], user_id: OptionalUserId, session: SessionDep
) -> ListingPage:
    if user_id is not None:
        await active_user(session, user_id)
    return await listings.search(session, params, guest=user_id is None)


# POST A NEW LISTING: check the neighborhood and photos, insert the listing and its photos,
# then answer with the full listing.
@router.post(
    "/listings",
    operation_id="createListing",
    summary="Post a new listing",
    status_code=201,
    responses=error_responses(400, 401, 403),
)
async def create_listing(body: ListingInput, user_id: CurrentUserId, session: SessionDep) -> ListingDetail:
    viewer = await active_user(session, user_id)
    await listings.check_neighborhood(session, body.neighborhoodId)
    await listings.check_photos(session, body.photos, viewer.id)

    listing_id = uuid.uuid4()
    # Rename API fields to database columns (e.g. rentAmount → rent_amount).
    values = {listings.COLUMNS[field]: value for field, value in body.model_dump(exclude={"photos"}).items()}
    await session.execute(insert(Listing).values(id=listing_id, owner_id=viewer.id, **values))
    if body.photos:
        await session.execute(insert(ListingPhoto), listings.photo_rows(listing_id, body.photos))
    await session.commit()

    logger.info("Listing created", extra={"listing_id": str(listing_id), "user_id": str(viewer.id)})
    return await listings.detail(session, listing_id, viewer)


# MY LISTINGS (owner's "My listings" screen).
@router.get(
    "/me/listings",
    operation_id="getMyListings",
    summary="Listings posted by the current user",
    responses=error_responses(401, 403),
)
async def get_my_listings(user_id: CurrentUserId, session: SessionDep) -> list[ListingSummary]:
    viewer = await active_user(session, user_id)
    return await listings.my_listings(session, viewer.id)


# RECOMMENDED FOR YOU: uses my gender, plus either my roommate profile (budget, areas) and my
# university, or — with basedOn=answers — only the answers to the "Homes picked for you" questions.
# Signed-in users only. Nothing here is saved.
@router.get(
    "/listings/recommended",
    operation_id="getRecommendedListings",
    summary="Listings picked for you (budget, preferred areas, distance to your university)",
    responses=error_responses(400, 401, 403),
)
async def get_recommended_listings(
    params: Annotated[RecommendationParams, Query()], user_id: CurrentUserId, session: SessionDep
) -> list[RecommendedListing]:
    # Declared before /listings/{listingId} so "recommended" isn't read as an id.
    viewer = await active_user(session, user_id)
    gender = await session.scalar(select(User.gender).where(User.id == viewer.id))
    if params.basedOn == "answers":
        prefs = listings.Preferences(params.budgetMin, params.budgetMax, list(params.areaIds or []), params.groupSize or 1)
        university_id = params.universityId
    else:
        profile = await session.get(RoommateProfile, viewer.id)
        prefs = listings.Preferences.from_profile(profile) if profile else None
        university_id = viewer.university_id
    return await listings.recommended(session, viewer, prefs, gender, university_id, params.type, params.limit)


# ONE LISTING'S PAGE (visibility rules are in listings.detail).
# PUBLIC: guests see active listings, but never the owner's phone, surname or exact pin.
@router.get(
    "/listings/{listingId}",
    operation_id="getListing",
    summary="Get one listing (open to guests, with private details hidden)",
    responses=error_responses(401, 403, 404),
)
async def get_listing(listingId: uuid.UUID, user_id: OptionalUserId, session: SessionDep) -> ListingDetail:
    viewer = await active_user(session, user_id) if user_id is not None else None
    return await listings.detail(session, listingId, viewer)


# EDIT A LISTING: only the owner or an admin (owned_listing checks that).
# Only sent fields change. If photos are sent, they REPLACE the old photo list.
@router.patch(
    "/listings/{listingId}",
    operation_id="updateListing",
    summary="Edit a listing or change its status",
    responses=error_responses(400, 401, 403, 404),
)
async def update_listing(
    listingId: uuid.UUID, body: ListingUpdate, user_id: CurrentUserId, session: SessionDep
) -> ListingDetail:
    viewer = await active_user(session, user_id)
    listing = await listings.owned_listing(session, listingId, viewer)

    changes = body.model_dump(exclude_unset=True)
    photos = changes.pop("photos", None)
    if "neighborhoodId" in changes:
        await listings.check_neighborhood(session, changes["neighborhoodId"])
    if photos is not None:
        await listings.check_photos(session, photos, listing.owner_id)

    values = {listings.COLUMNS[field]: value for field, value in changes.items()}
    # Re-activating a listing also counts as "confirmed available now".
    if changes.get("status") == "active" and listing.status != "active":
        values["last_confirmed_at"] = func.now()
    await session.execute(
        update(Listing)
        .where(Listing.id == listing.id)
        .values(**values, updated_at=func.now())
        .execution_options(synchronize_session=False)
    )
    if photos is not None:
        await session.execute(delete(ListingPhoto).where(ListingPhoto.listing_id == listing.id))
        if photos:
            await session.execute(insert(ListingPhoto), listings.photo_rows(listing.id, photos))
    await session.commit()

    logger.info("Listing updated", extra={"listing_id": str(listing.id), "user_id": str(viewer.id)})
    return await listings.detail(session, listing.id, viewer)


# CONFIRM STILL AVAILABLE: resets the 30-day "maybe outdated" clock (last_confirmed_at = now).
@router.post(
    "/listings/{listingId}/confirm",
    operation_id="confirmListing",
    summary="Confirm the listing is still available",
    responses=error_responses(401, 403, 404),
)
async def confirm_listing(listingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> ListingDetail:
    viewer = await active_user(session, user_id)
    listing = await listings.owned_listing(session, listingId, viewer)
    await session.execute(
        update(Listing)
        .where(Listing.id == listing.id)
        .values(status="active", last_confirmed_at=func.now(), updated_at=func.now())
        .execution_options(synchronize_session=False)
    )
    await session.commit()
    return await listings.detail(session, listing.id, viewer)


# REMOVE A LISTING ("soft delete": status becomes "removed", the row stays). Answers 204 = done, no content.
@router.delete(
    "/listings/{listingId}",
    operation_id="deleteListing",
    summary="Remove a listing",
    status_code=204,
    response_class=Response,
    responses=error_responses(401, 403, 404),
)
async def delete_listing(listingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Response:
    viewer = await active_user(session, user_id)
    listing = await listings.owned_listing(session, listingId, viewer)
    # Kept as "removed" rather than deleted, so reports and chats about it still make sense.
    await session.execute(
        update(Listing)
        .where(Listing.id == listing.id)
        .values(status="removed", updated_at=func.now())
        .execution_options(synchronize_session=False)
    )
    await session.commit()
    logger.info("Listing removed", extra={"listing_id": str(listing.id), "user_id": str(viewer.id)})
    return Response(status_code=204)
