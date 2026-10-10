import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Query, Response
from sqlalchemy import and_, delete, exists, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from .. import models as m
from ..dependencies import CurrentUserId, SessionDep
from ..errors import ApiError, error_responses
from ..matching import compatibility
from ..profiles import active_user
from ..schemas import (
    NeighborhoodRef,
    RoommateMatch,
    RoommatePage,
    RoommatePerson,
    RoommateProfile,
    RoommateProfileInput,
    RoommateSearchParams,
)

router = APIRouter(tags=["roommates"])

PROFILE_REQUIRED = ApiError(400, "ROOMMATE_PROFILE_REQUIRED", "Create your roommate profile first.")
NOT_FOUND = ApiError(404, "ROOMMATE_NOT_FOUND", "This roommate profile is not available.")

COLUMNS = {
    "isActive": "is_active",
    "situation": "situation",
    "budgetMin": "budget_min",
    "budgetMax": "budget_max",
    "preferredNeighborhoodIds": "preferred_neighborhood_ids",
    "moveInDate": "move_in_date",
    "roommatesWanted": "roommates_wanted",
    "sleepSchedule": "sleep_schedule",
    "cleanliness": "cleanliness",
    "smoking": "smoking",
    "guests": "guests",
    "studyNoise": "study_noise",
    "cooking": "cooking",
    "pets": "pets",
    "interests": "interests",
    "bio": "bio",
    "linkedListingId": "linked_listing_id",
}

_people = (
    select(m.RoommateProfile, m.User.id.label("u_id"), m.User.full_name, m.User.gender, m.User.university_id,
           m.User.avatar_url, m.University.name_en.label("university_name"))
    .join(m.User, m.User.id == m.RoommateProfile.user_id)
    .outerjoin(m.University, m.University.id == m.User.university_id)
)


async def _neighborhood_refs(session: SessionDep, ids: set[int]) -> dict[int, NeighborhoodRef]:
    if not ids:
        return {}
    rows = (
        await session.execute(
            select(m.Neighborhood.id, m.Neighborhood.name_en, m.Neighborhood.name_ckb, m.Neighborhood.name_ar)
            .where(m.Neighborhood.id.in_(ids))
        )
    ).all()
    return {r.id: NeighborhoodRef(id=r.id, nameEn=r.name_en, nameCkb=r.name_ckb, nameAr=r.name_ar) for r in rows}


def _profile_out(profile: m.RoommateProfile, refs: dict[int, NeighborhoodRef]) -> RoommateProfile:
    return RoommateProfile(
        isActive=profile.is_active,
        situation=profile.situation,  # type: ignore[arg-type]
        budgetMin=profile.budget_min,
        budgetMax=profile.budget_max,
        preferredNeighborhoods=[refs[i] for i in profile.preferred_neighborhood_ids if i in refs],
        moveInDate=profile.move_in_date,
        roommatesWanted=profile.roommates_wanted,
        sleepSchedule=profile.sleep_schedule,  # type: ignore[arg-type]
        cleanliness=profile.cleanliness,
        smoking=profile.smoking,  # type: ignore[arg-type]
        guests=profile.guests,  # type: ignore[arg-type]
        studyNoise=profile.study_noise,  # type: ignore[arg-type]
        cooking=profile.cooking,  # type: ignore[arg-type]
        pets=profile.pets,  # type: ignore[arg-type]
        interests=profile.interests,
        bio=profile.bio,
        linkedListingId=profile.linked_listing_id,
        updatedAt=profile.updated_at,
    )


def _match_out(me: m.RoommateProfile, my_university: int | None, row: Any, refs: dict[int, NeighborhoodRef]) -> RoommateMatch:
    other: m.RoommateProfile = row.RoommateProfile
    result = compatibility(me, other, same_university=my_university is not None and my_university == row.university_id)
    return RoommateMatch(
        user=RoommatePerson(
            id=row.u_id, fullName=row.full_name, gender=row.gender, universityId=row.university_id,
            universityName=row.university_name, avatarUrl=row.avatar_url,
        ),
        profile=_profile_out(other, refs),
        score=result.score,
        highlights=result.highlights,  # type: ignore[arg-type]
        conflicts=result.conflicts,  # type: ignore[arg-type]
        sharedInterests=result.shared_interests,
    )


def _not_blocked(viewer_id: uuid.UUID):  # type: ignore[no-untyped-def]
    """Neither user has blocked the other."""
    return ~exists().where(
        or_(
            and_(m.Block.blocker_id == viewer_id, m.Block.blocked_id == m.User.id),
            and_(m.Block.blocker_id == m.User.id, m.Block.blocked_id == viewer_id),
        )
    )


async def _my_profile(session: SessionDep, user_id: uuid.UUID) -> m.RoommateProfile | None:
    return await session.get(m.RoommateProfile, user_id, populate_existing=True)


@router.get(
    "/me/roommate-profile",
    operation_id="getMyRoommateProfile",
    summary="Your roommate profile and housing preferences",
    responses=error_responses(401, 404),
)
async def get_my_roommate_profile(user_id: CurrentUserId, session: SessionDep) -> RoommateProfile:
    viewer = await active_user(session, user_id)
    profile = await _my_profile(session, viewer.id)
    if profile is None:
        raise ApiError(404, "ROOMMATE_PROFILE_NOT_FOUND", "You haven't created a roommate profile yet.")
    return _profile_out(profile, await _neighborhood_refs(session, set(profile.preferred_neighborhood_ids)))


@router.put(
    "/me/roommate-profile",
    operation_id="saveMyRoommateProfile",
    summary="Create or update your roommate profile",
    responses=error_responses(400, 401, 403),
)
async def save_my_roommate_profile(body: RoommateProfileInput, user_id: CurrentUserId, session: SessionDep) -> RoommateProfile:
    viewer = await active_user(session, user_id)
    if viewer.role != "student":
        raise ApiError(403, "STUDENTS_ONLY", "The roommate finder is for students.")

    if body.preferredNeighborhoodIds:
        refs = await _neighborhood_refs(session, set(body.preferredNeighborhoodIds))
        if len(refs) != len(body.preferredNeighborhoodIds):
            raise ApiError(400, "INVALID_NEIGHBORHOOD", "Choose listed neighborhoods.")
    if body.linkedListingId is not None:
        listing = await session.get(m.Listing, body.linkedListingId)
        if listing is None or listing.owner_id != viewer.id or listing.status == "removed":
            raise ApiError(400, "INVALID_LISTING", "Link one of your own listings.")

    values = {COLUMNS[field]: value for field, value in body.model_dump().items()}
    await session.execute(
        pg_insert(m.RoommateProfile)
        .values(user_id=viewer.id, **values)
        .on_conflict_do_update(index_elements=[m.RoommateProfile.user_id], set_={**values, "updated_at": m.NOW})
    )
    await session.commit()
    profile = await _my_profile(session, viewer.id)
    assert profile is not None
    return _profile_out(profile, await _neighborhood_refs(session, set(profile.preferred_neighborhood_ids)))


@router.delete(
    "/me/roommate-profile",
    operation_id="deleteMyRoommateProfile",
    summary="Delete your roommate profile",
    status_code=204,
    response_class=Response,
    responses=error_responses(401),
)
async def delete_my_roommate_profile(user_id: CurrentUserId, session: SessionDep) -> Response:
    viewer = await active_user(session, user_id)
    await session.execute(delete(m.RoommateProfile).where(m.RoommateProfile.user_id == viewer.id))
    await session.commit()
    return Response(status_code=204)


@router.get(
    "/roommates",
    operation_id="searchRoommates",
    summary="Compatible roommates, best match first",
    responses=error_responses(400, 401),
)
async def search_roommates(
    params: Annotated[RoommateSearchParams, Query()], user_id: CurrentUserId, session: SessionDep
) -> RoommatePage:
    viewer = await active_user(session, user_id)
    me = await _my_profile(session, viewer.id)
    if me is None:
        raise PROFILE_REQUIRED
    my_gender = await session.scalar(select(m.User.gender).where(m.User.id == viewer.id))

    query = _people.where(
        m.RoommateProfile.is_active.is_(True),
        m.User.id != viewer.id,
        m.User.role == "student",
        m.User.is_banned.is_(False),
        m.User.gender == my_gender,  # roommates are matched with the same gender
        _not_blocked(viewer.id),
    )
    if params.situation:
        query = query.where(m.RoommateProfile.situation == params.situation)
    if params.neighborhoodId is not None:
        query = query.where(m.RoommateProfile.preferred_neighborhood_ids.any(params.neighborhoodId))

    rows = (await session.execute(query.limit(1000))).all()
    refs = await _neighborhood_refs(session, {i for r in rows for i in r.RoommateProfile.preferred_neighborhood_ids})
    matches = [_match_out(me, viewer.university_id, row, refs) for row in rows]
    if params.minScore is not None:
        matches = [match for match in matches if match.score >= params.minScore]
    matches.sort(key=lambda match: (-match.score, -match.profile.updatedAt.timestamp()))

    return RoommatePage(
        items=matches[params.offset : params.offset + params.limit],
        total=len(matches),
        limit=params.limit,
        offset=params.offset,
    )


@router.get(
    "/roommates/{userId}",
    operation_id="getRoommate",
    summary="One student's roommate profile and how well you match",
    responses=error_responses(400, 401, 404),
)
async def get_roommate(userId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> RoommateMatch:
    viewer = await active_user(session, user_id)
    me = await _my_profile(session, viewer.id)
    if me is None:
        raise PROFILE_REQUIRED
    my_gender = await session.scalar(select(m.User.gender).where(m.User.id == viewer.id))

    row = (
        await session.execute(
            _people.where(
                m.User.id == userId,
                m.User.id != viewer.id,
                m.RoommateProfile.is_active.is_(True),
                m.User.is_banned.is_(False),
                m.User.gender == my_gender,
                _not_blocked(viewer.id),
            )
        )
    ).one_or_none()
    if row is None:
        raise NOT_FOUND
    refs = await _neighborhood_refs(session, set(row.RoommateProfile.preferred_neighborhood_ids))
    return _match_out(me, viewer.university_id, row, refs)
