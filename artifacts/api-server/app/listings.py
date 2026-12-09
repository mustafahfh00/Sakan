"""Listing logic: the database queries behind the listing endpoints (routers/listings.py).

Main functions:
  search()      → the Listings tab search with all filters (also used by the AI assistant)
  detail()      → one listing's full page
  recommended() → "Recommended for you" on the Home screen
  distance_km() → distance from a university to each listing (haversine formula)
  public_location() → privacy: exact pin or only the neighborhood area
"""

import datetime as dt
from dataclasses import dataclass, field
import uuid
from typing import Any

from sqlalchemy import Float, Select, String, cast, exists, func, null, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ColumnElement

from .errors import ApiError
from .models import Listing, ListingPhoto, Neighborhood, RoommateProfile, University, UploadedPhoto, User, Verification
from .schemas import (
    UPLOADED_PHOTO_RE,
    ListingDetail,
    ListingLocation,
    ListingOwner,
    ListingPage,
    ListingPhoto as ListingPhotoOut,
    ListingRef,
    ListingSearchParams,
    ListingSummary,
    RecommendedListing,
)

EARTH_RADIUS_KM = 6371.0  # used by the distance formula

# The same "not found" error, reused in several places.
LISTING_NOT_FOUND =ApiError(404, "LISTING_NOT_FOUND", "This listing is no longer available.")

# API field name -> listings table column
COLUMNS = {
    "type": "type",
    "title": "title",
    "description": "description",
    "rentAmount": "rent_amount",
    "currency": "currency",
    "billsIncluded": "bills_included",
    "deposit": "deposit",
    "bedrooms": "bedrooms",
    "bathrooms": "bathrooms",
    "floor": "floor",
    "furnished": "furnished",
    "maxOccupants": "max_occupants",
    "genderPreference": "gender_preference",
    "neighborhoodId": "neighborhood_id",
    "addressText": "address_text",
    "lat": "lat",
    "lng": "lng",
    "showExactLocation": "show_exact_location",
    "amenities": "amenities",
    "availableFrom": "available_from",
    "status": "status",
    "minRentalMonths": "min_rental_months",
    "estimatedUtilities": "estimated_utilities",
    "rules": "rules",
    "electricity": "electricity",
    "water": "water",
    "internetAvailable": "internet_available",
}

# A listing without its own pin is placed at its neighborhood's centre.
_lat = cast(func.coalesce(Listing.lat, Neighborhood.lat), Float)
_lng = cast(func.coalesce(Listing.lng, Neighborhood.lng), Float)


# DISTANCE: the haversine formula = the distance between two points on a globe (the Earth is round,
# so we can't use a straight-line ruler). It is written as SQL, so PostgreSQL calculates it for
# every listing inside the query — fast, and lets us filter/sort by distance.
def distance_km(lat: float, lng: float) -> ColumnElement[float]:
    """Great-circle (haversine) distance in km from (lat, lng) to each listing."""
    half_dlat = func.radians(_lat - lat) / 2
    half_dlng = func.radians(_lng - lng) / 2
    a = func.power(func.sin(half_dlat), 2) + func.cos(func.radians(lat)) * func.cos(
        func.radians(_lat)
    ) * func.power(func.sin(half_dlng), 2)
    return 2 * EARTH_RADIUS_KM * func.asin(func.least(1.0, func.sqrt(a)))


# A small sub-query: the first photo of each listing (shown on the listing card).
_cover_photo = (
    select(ListingPhoto.url)
    .where(ListingPhoto.listing_id == Listing.id)
    .order_by(ListingPhoto.sort_order, ListingPhoto.id)
    .limit(1)
    .correlate(Listing)
    .scalar_subquery()
)


# The base SELECT used everywhere: listing + its neighborhood + cover photo + distance,
# joined with the owner (so we can hide listings of banned owners).
def _summary_query(distance: ColumnElement[float] | None) -> Select[Any]:
    return (
        select(
            Listing,
            Neighborhood.id.label("n_id"),
            Neighborhood.name_en.label("n_en"),
            Neighborhood.name_ckb.label("n_ckb"),
            Neighborhood.name_ar.label("n_ar"),
            Neighborhood.lat.label("n_lat"),
            Neighborhood.lng.label("n_lng"),
            _cover_photo.label("cover"),
            # An untyped NULL comes back as text; cast so the column is always a float.
            (distance if distance is not None else cast(null(), Float)).label("distance"),
        )
        .join(Neighborhood, Listing.neighborhood_id == Neighborhood.id)
        .join(User, Listing.owner_id == User.id)
    )


# PRIVACY: decides which location other people see.
# Exact pin → only if the owner chose to share it with members, or the viewer is the owner / an admin.
# Guests (not signed in) never get the exact pin, even if the owner shares it with members.
# Otherwise → the neighborhood centre, marked "approximate" (the map draws a shaded circle).
def public_location(
    listing: Listing, n_lat: float, n_lng: float, privileged: bool = False, guest: bool = False
) -> ListingLocation:
    """The exact pin only if the owner shares it (or the viewer owns/moderates it); else the neighborhood centre."""
    shared = listing.show_exact_location and not guest
    if listing.lat is not None and listing.lng is not None and (shared or privileged):
        return ListingLocation(lat=listing.lat, lng=listing.lng, approximate=False)
    return ListingLocation(lat=n_lat, lng=n_lng, approximate=True)


# "Lana Ahmed" → "Lana": what guests see of an owner's name.
def first_name(full_name: str) -> str:
    return full_name.split()[0] if full_name.split() else full_name


# Turns one database row into the fields of a listing card (names the app expects, e.g. rentAmount).
# `guest` = the viewer is not signed in (location is always approximate for them).
def _summary_fields(row: Any, guest: bool = False) -> dict[str, Any]:
    listing: Listing = row.Listing
    return {
        "id": listing.id,
        "type": listing.type,
        "title": listing.title,
        "rentAmount": listing.rent_amount,
        "currency": listing.currency,
        "bedrooms": listing.bedrooms,
        "bathrooms": listing.bathrooms,
        "furnished": listing.furnished,
        "maxOccupants": listing.max_occupants,
        "genderPreference": listing.gender_preference,
        "neighborhood": {"id": row.n_id, "nameEn": row.n_en, "nameCkb": row.n_ckb, "nameAr": row.n_ar},
        "coverPhotoUrl": row.cover,
        "distanceKm": round(row.distance, 1) if row.distance is not None else None,
        "location": public_location(listing, row.n_lat, row.n_lng, guest=guest),
        "availableFrom": listing.available_from,
        "status": listing.status,
        "lastConfirmedAt": listing.last_confirmed_at,
        "createdAt": listing.created_at,
    }


# Gets a university's map position (lat, lng). Unknown id → 400 error.
async def university_coordinates(session: AsyncSession, university_id: int) -> tuple[float, float]:
    row = (
        await session.execute(select(University.lat, University.lng).where(University.id == university_id))
    ).one_or_none()
    if row is None:
        raise ApiError(400, "INVALID_UNIVERSITY", "Choose a listed university.")
    return row.lat, row.lng


# Makes the user's search text safe for SQL "LIKE" (so % and _ are treated as normal characters).
def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


# SEARCH: builds one SQL query step by step — each filter the user chose adds a WHERE condition.
# Returns one "page" of results (limit/offset) plus the total count (for endless scrolling).
# `guest` = nobody is signed in, so every location is approximate.
async def search(session: AsyncSession, params: ListingSearchParams, guest: bool = False) -> ListingPage:
    # If a university is chosen, calculate each listing's distance to it.
    distance = None
    if params.universityId is not None:
        distance = distance_km(*await university_coordinates(session, params.universityId))

    # Only active listings, and never listings from banned owners.
    query = _summary_query(distance).where(Listing.status == "active", User.is_banned.is_(False))

    # Free-text search in title, description, address and neighborhood name.
    if params.q:
        pattern = f"%{_escape_like(params.q)}%"
        query = query.where(
            or_(
                Listing.title.ilike(pattern, escape="\\"),
                Listing.description.ilike(pattern, escape="\\"),
                Listing.address_text.ilike(pattern, escape="\\"),
                Neighborhood.name_en.ilike(pattern, escape="\\"),
            )
        )
    if params.type:
        query = query.where(Listing.type == params.type)
    if params.minRent is not None or params.maxRent is not None or params.currency:
        # Rents in different currencies can't be compared, so a price range applies to one currency.
        query = query.where(Listing.currency == (params.currency or "IQD"))
    if params.minRent is not None:
        query = query.where(Listing.rent_amount >= params.minRent)
    if params.maxRent is not None:
        query = query.where(Listing.rent_amount <= params.maxRent)
    if params.minBedrooms is not None:
        query = query.where(Listing.bedrooms >= params.minBedrooms)
    if params.minOccupants is not None:
        query = query.where(Listing.max_occupants >= params.minOccupants)
    if params.furnished:
        query = query.where(Listing.furnished == params.furnished)
    if params.forGender:
        # e.g. a female student sees listings for "female" or "any".
        query = query.where(Listing.gender_preference.in_([params.forGender, "any"]))
    if params.neighborhoodId is not None:
        query = query.where(Listing.neighborhood_id == params.neighborhoodId)
    if params.availableBy is not None:
        query = query.where(Listing.available_from <= params.availableBy)
    if params.amenities:
        # The listing must have ALL the chosen amenities (@> = "array contains").
        query = query.where(Listing.amenities.contains(params.amenities))
    if distance is not None and params.maxDistanceKm is not None:
        query = query.where(distance <= params.maxDistanceKm)

    # How many listings match in total (before cutting into pages).
    total = await session.scalar(select(func.count()).select_from(query.order_by(None).subquery()))

    # Sorting options: newest, cheapest, most expensive, nearest, recently confirmed.
    order = {
        "newest": [Listing.created_at.desc()],
        "price_asc": [Listing.rent_amount.asc()],
        "price_desc": [Listing.rent_amount.desc()],
        "distance": [distance.asc()] if distance is not None else [],
        "recently_confirmed": [Listing.last_confirmed_at.desc()],
    }[params.sort]
    rows = (await session.execute(query.order_by(*order, Listing.id).limit(params.limit).offset(params.offset))).all()

    return ListingPage(
        items=[ListingSummary.model_validate(_summary_fields(row, guest)) for row in rows],
        total=total or 0,
        limit=params.limit,
        offset=params.offset,
    )


# The owner's own listings ("My listings" screen), newest first, without removed ones.
async def my_listings(session: AsyncSession, owner_id: uuid.UUID) -> list[ListingSummary]:
    rows = (
        await session.execute(
            _summary_query(None)
            .where(Listing.owner_id == owner_id, Listing.status != "removed")
            .order_by(Listing.created_at.desc())
        )
    ).all()
    return [ListingSummary.model_validate(_summary_fields(row)) for row in rows]


# LISTING DETAILS page. Also applies the visibility rules:
#  - removed listings: only admins see them
#  - hidden listings or banned owners: only the owner/admin
#  - owner's phone number: only if the owner made it visible
#  - GUESTS (viewer is None): active listings only, the owner's first name only, no phone,
#    no exact pin — contacting an owner needs an account
# and counts one more view (when another signed-in user opens it).
async def detail(session: AsyncSession, listing_id: uuid.UUID, viewer, count_view: bool = True) -> ListingDetail:  # type: ignore[no-untyped-def]
    """Full listing as `viewer` (a row from profiles.active_user, or None for a guest) is allowed to see it."""
    guest = viewer is None
    distance = None
    if viewer is not None and viewer.university_id is not None:
        distance = distance_km(*await university_coordinates(session, viewer.university_id))

    row = (
        await session.execute(
            _summary_query(distance)
            .add_columns(
                User.full_name.label("owner_name"),
                User.role.label("owner_role"),
                User.phone.label("owner_phone"),
                User.phone_visible.label("owner_phone_visible"),
                User.is_banned.label("owner_banned"),
                exists().where(Verification.user_id == User.id, Verification.status == "approved").label("owner_verified"),
            )
            .where(Listing.id == listing_id)
            # Re-read even if this session already loaded the listing before an UPDATE.
            .execution_options(populate_existing=True)
        )
    ).one_or_none()
    if row is None:
        raise LISTING_NOT_FOUND

    listing: Listing = row.Listing
    is_mine = not guest and listing.owner_id == viewer.id
    is_admin = not guest and viewer.role == "admin"
    privileged = is_mine or is_admin
    if listing.status == "removed" and not is_admin:
        raise LISTING_NOT_FOUND
    if (listing.status == "hidden" or row.owner_banned) and not privileged:
        raise LISTING_NOT_FOUND

    view_count = listing.view_count
    # Only signed-in visitors count as views, so the number can't be inflated anonymously.
    if not is_mine and not guest and count_view:
        # Increment in SQL so simultaneous views aren't lost.
        await session.execute(
            update(Listing)
            .where(Listing.id == listing.id)
            .values(view_count=Listing.view_count + 1)
            .execution_options(synchronize_session=False)
        )
        await session.commit()
        view_count += 1

    photos = (
        await session.execute(
            select(ListingPhoto.id, ListingPhoto.url)
            .where(ListingPhoto.listing_id == listing.id)
            .order_by(ListingPhoto.sort_order, ListingPhoto.id)
        )
    ).all()

    location = public_location(listing, row.n_lat, row.n_lng, privileged, guest)

    return ListingDetail.model_validate(
        {
            **_summary_fields(row, guest),
            "description": listing.description,
            "billsIncluded": listing.bills_included,
            "deposit": listing.deposit,
            "floor": listing.floor,
            "amenities": listing.amenities,
            "addressText": listing.address_text,
            "minRentalMonths": listing.min_rental_months,
            "estimatedUtilities": listing.estimated_utilities,
            "rules": listing.rules,
            "electricity": listing.electricity,
            "water": listing.water,
            "internetAvailable": listing.internet_available,
            "ownerVerified": bool(row.owner_verified),
            "showExactLocation": listing.show_exact_location,
            "location": location,
            "photos": [ListingPhotoOut(id=p.id, url=p.url) for p in photos],
            "owner": ListingOwner(
                id=listing.owner_id,
                fullName=first_name(row.owner_name) if guest else row.owner_name,
                role=row.owner_role,
                phone=row.owner_phone if not guest and (row.owner_phone_visible or privileged) else None,
            ),
            "viewCount": view_count,
            "isMine": is_mine,
        }
    )


# Before saving a listing: the neighborhood must be one of ours.
async def check_neighborhood(session: AsyncSession, neighborhood_id: int) -> None:
    if await session.scalar(select(Neighborhood.id).where(Neighborhood.id == neighborhood_id)) is None:
        raise ApiError(400, "INVALID_NEIGHBORHOOD", "Choose a listed neighborhood.")


# Before saving a listing: you can only attach photos YOU uploaded (not someone else's).
async def check_photos(session: AsyncSession, urls: list[str], owner_id: uuid.UUID) -> None:
    """Uploaded photos (/api/photos/...) must have been uploaded by this user."""
    ids = {uuid.UUID(url.rsplit("/", 1)[1]) for url in urls if UPLOADED_PHOTO_RE.match(url)}
    if not ids:
        return
    owned = await session.scalar(
        select(func.count()).where(UploadedPhoto.id.in_(ids), UploadedPhoto.owner_id == owner_id)
    )
    if owned != len(ids):
        raise ApiError(400, "INVALID_PHOTO", "One of the photos could not be found. Upload it again.")
    # Scam guard: the very same picture already uploaded by SOMEONE ELSE is probably copied from another listing.
    mine = select(UploadedPhoto.content_hash).where(UploadedPhoto.id.in_(ids)).subquery()
    copied = await session.scalar(
        select(func.count())
        .select_from(UploadedPhoto)
        .join(mine, UploadedPhoto.content_hash == mine.c.content_hash)
        .join(ListingPhoto, ListingPhoto.url == func.concat("/api/photos/", cast(UploadedPhoto.id, String)))
        .where(UploadedPhoto.owner_id != owner_id)
    )
    if copied:
        raise ApiError(400, "DUPLICATE_PHOTO", "This photo is already used by another person's listing. Use your own photos.")


# Prepares the listing_photos rows to insert, keeping the photo order (0, 1, 2...).
def photo_rows(listing_id: uuid.UUID, urls: list[str]) -> list[dict[str, Any]]:
    return [{"listing_id": listing_id, "url": url, "sort_order": index} for index, url in enumerate(urls)]


async def listing_refs(session: AsyncSession, ids: set[uuid.UUID]) -> dict[uuid.UUID, ListingRef]:
    """Small listing cards (for chat messages and conversation headers)."""
    if not ids:
        return {}
    rows = (
        await session.execute(
            select(
                Listing.id, Listing.title, Listing.rent_amount, Listing.currency, Listing.status, _cover_photo.label("cover")
            ).where(Listing.id.in_(ids))
        )
    ).all()
    return {
        row.id: ListingRef(
            id=row.id, title=row.title, coverPhotoUrl=row.cover, rentAmount=row.rent_amount,
            currency=row.currency, status=row.status,
        )
        for row in rows
    }


# What a recommendation is based on: either the student's roommate profile, or the answers they just
# gave in the "Homes picked for you" questions (never saved). None = no preference.
@dataclass
class Preferences:
    budget_min: int | None = None  # per person, IQD
    budget_max: int | None = None
    area_ids: list[int] = field(default_factory=list)
    group_size: int = 1  # people who will live together (incl. the student)

    @classmethod
    def from_profile(cls, profile: RoommateProfile) -> "Preferences":
        return cls(profile.budget_min, profile.budget_max, list(profile.preferred_neighborhood_ids or []), profile.roommates_wanted + 1)


# "RECOMMENDED FOR YOU" (Home screen). Gives each listing points:
#   fits the budget +40 · in a preferred area +25
#   within 2 km of the university +20 (within 5 km +10) · confirmed in the last 14 days +10
#   big enough for the group +5
# Then returns the best ones, with the reasons shown as tags in the app.
# `university_id` = where distances are measured from (None = distance doesn't matter);
# `listing_type` = only this kind of place.
async def recommended(  # type: ignore[no-untyped-def]
    session: AsyncSession, viewer, prefs: Preferences | None, gender: str,
    university_id: int | None, listing_type: str | None = None, limit: int = 10,
) -> list[RecommendedListing]:
    """Rank active listings for a student: budget, preferred areas, distance to their university, freshness."""
    distance = None
    if university_id is not None:
        distance = distance_km(*await university_coordinates(session, university_id))

    query = (
        _summary_query(distance)
        .where(
            Listing.status == "active",
            User.is_banned.is_(False),
            Listing.owner_id != viewer.id,
            Listing.gender_preference.in_([gender, "any"]),
        )
        .order_by(distance.asc() if distance is not None else Listing.created_at.desc())
        .limit(300)
    )
    if listing_type:
        query = query.where(Listing.type == listing_type)
    rows = (await session.execute(query)).all()

    group_size = prefs.group_size if prefs else 1
    has_budget = prefs is not None and (prefs.budget_min is not None or prefs.budget_max is not None)
    scored: list[tuple[int, float, RecommendedListing]] = []
    for row in rows:
        listing: Listing = row.Listing
        score, reasons = 0, []
        if has_budget and listing.currency == "IQD":
            assert prefs is not None
            # For a whole apartment the rent is split between the people sharing it.
            sharers = max(1, min(listing.max_occupants, group_size)) if listing.type == "apartment" else 1
            per_person = listing.rent_amount / sharers
            low = (prefs.budget_min or 0) * 0.6
            if low <= per_person <= (prefs.budget_max if prefs.budget_max is not None else float("inf")):
                score += 40
                reasons.append("budget")
            elif prefs.budget_max is not None and per_person <= prefs.budget_max * 1.15:
                score += 15
        if prefs is not None and listing.neighborhood_id in prefs.area_ids:
            score += 25
            reasons.append("area")
        if row.distance is not None:
            if row.distance <= 2:
                score += 20
                reasons.append("near_university")
            elif row.distance <= 5:
                score += 10
        if _days_since(listing.last_confirmed_at) <= 14:
            score += 10
            reasons.append("fresh")
        if prefs is not None and listing.max_occupants >= group_size > 1:
            score += 5
            reasons.append("fits_group")
        if score > 0:
            summary = ListingSummary.model_validate(_summary_fields(row))
            scored.append((score, row.distance if row.distance is not None else 0.0, RecommendedListing(listing=summary, reasons=reasons)))

    # Highest score first; if equal, nearest first. Keep the best `limit`.
    scored.sort(key=lambda item: (-item[0], item[1]))
    return [item[2] for item in scored[:limit]]


# How many days ago a date was.
def _days_since(moment: dt.datetime) -> int:
    return (dt.datetime.now(dt.timezone.utc) - moment).days


# PERMISSION CHECK before edit / delete / confirm: only the owner (or an admin) may change a listing.
# Anyone else gets 403 "Only the owner can change this listing."
async def owned_listing(session: AsyncSession, listing_id: uuid.UUID, viewer) -> Listing:  # type: ignore[no-untyped-def]
    """A listing the viewer may change: their own, or any if they are an admin."""
    listing = await session.get(Listing, listing_id)
    if listing is None or listing.status == "removed":
        raise LISTING_NOT_FOUND
    if listing.owner_id != viewer.id and viewer.role != "admin":
        raise ApiError(403, "NOT_LISTING_OWNER", "Only the owner can change this listing.")
    return listing
