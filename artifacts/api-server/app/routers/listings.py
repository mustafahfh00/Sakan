import logging
import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import delete, func, insert, select, update

from .. import listings
from ..dependencies import CurrentUserId, SessionDep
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
    RecommendedListing,
)

logger = logging.getLogger("sakan")
router = APIRouter(tags=["listings"])


@router.get(
    "/listings",
    operation_id="searchListings",
    summary="Search active listings",
    responses=error_responses(400, 401),
)
async def search_listings(
    params: Annotated[ListingSearchParams, Query()], user_id: CurrentUserId, session: SessionDep
) -> ListingPage:
    await active_user(session, user_id)
    return await listings.search(session, params)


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
    values = {listings.COLUMNS[field]: value for field, value in body.model_dump(exclude={"photos"}).items()}
    await session.execute(insert(Listing).values(id=listing_id, owner_id=viewer.id, **values))
    if body.photos:
        await session.execute(insert(ListingPhoto), listings.photo_rows(listing_id, body.photos))
    await session.commit()

    logger.info("Listing created", extra={"listing_id": str(listing_id), "user_id": str(viewer.id)})
    return await listings.detail(session, listing_id, viewer)


@router.get(
    "/me/listings",
    operation_id="getMyListings",
    summary="Listings posted by the current user",
    responses=error_responses(401, 403),
)
async def get_my_listings(user_id: CurrentUserId, session: SessionDep) -> list[ListingSummary]:
    viewer = await active_user(session, user_id)
    return await listings.my_listings(session, viewer.id)


@router.get(
    "/listings/recommended",
    operation_id="getRecommendedListings",
    summary="Listings picked for you (budget, preferred areas, distance to your university)",
    responses=error_responses(401, 403),
)
async def get_recommended_listings(user_id: CurrentUserId, session: SessionDep) -> list[RecommendedListing]:
    # Declared before /listings/{listingId} so "recommended" isn't read as an id.
    viewer = await active_user(session, user_id)
    gender = await session.scalar(select(User.gender).where(User.id == viewer.id))
    profile = await session.get(RoommateProfile, viewer.id)
    return await listings.recommended(session, viewer, profile, gender)


@router.get(
    "/listings/{listingId}",
    operation_id="getListing",
    summary="Get one listing",
    responses=error_responses(401, 403, 404),
)
async def get_listing(listingId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> ListingDetail:
    viewer = await active_user(session, user_id)
    return await listings.detail(session, listingId, viewer)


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
