"""Roommate finder endpoints.

    GET    /api/me/roommate-profile → my roommate profile
    PUT    /api/me/roommate-profile → create or update it (students only)
    DELETE /api/me/roommate-profile → delete it
    GET    /api/roommates           → compatible students, best match first (Roommates tab)
    GET    /api/roommates/preview   → PUBLIC: only HOW MANY students fit (for guests / no profile yet)
    GET    /api/roommates/{userId}  → one student + how well we match

The score itself is calculated in app/matching.py. The search and detail endpoints accept the
criteria of the current search (RoommateCriteria): they change the ranking and the score for that
search only and are never written to anyone's profile.
"""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Query, Response
from sqlalchemy import and_, delete, exists, false, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from .. import models as m
from ..dependencies import CurrentUserId, OptionalUserId, SessionDep
from ..errors import ApiError, error_responses
from ..matching import Wanted, compatibility
from ..profiles import active_user
from ..schemas import (
    NeighborhoodRef,
    RoommateCriteria,
    RoommateMatch,
    RoommatePage,
    RoommatePerson,
    RoommatePreview,
    RoommatePreviewParams,
    RoommateProfile,
    RoommateProfileInput,
    RoommateSearchParams,
)

router = APIRouter(tags=["roommates"])

PROFILE_REQUIRED = ApiError(400, "ROOMMATE_PROFILE_REQUIRED", "Create your roommate profile first.")
NOT_FOUND = ApiError(404, "ROOMMATE_NOT_FOUND", "This roommate profile is not available.")

# API field name -> roommate_profiles table column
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

# Base SQL query: roommate profiles + the person's name, gender and university.
_people = (
    select(m.RoommateProfile, m.User.id.label("u_id"), m.User.full_name, m.User.gender, m.User.university_id,
           m.User.avatar_url, m.University.name_en.label("university_name"))
    .join(m.User, m.User.id == m.RoommateProfile.user_id)
    .outerjoin(m.University, m.University.id == m.User.university_id)
)


# Loads the names of the given neighborhood ids (to show "preferred areas" with names).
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


# Converts a database row into the RoommateProfile answer the app expects.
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


# This search's criteria (API names) → the Wanted object the matching code understands.
def _wanted(criteria: RoommateCriteria) -> Wanted:
    return Wanted(
        situation=criteria.mySituation,
        budget_min=criteria.budgetMin,
        budget_max=criteria.budgetMax,
        area_ids=criteria.areaIds,
        sleep_schedule=criteria.sleepSchedule,
        min_cleanliness=criteria.minCleanliness,
        smoking=criteria.smoking,
        guests=criteria.guests,
        quiet_study=criteria.quietStudy,
        no_pets=criteria.noPets,
    )


# Compares ME with one other student (matching.compatibility) and builds the result card.
# Returns None when the other student clashes with something this search asked for (a dealbreaker),
# unless `keep_dealbreakers` (the detail page still opens, it just shows the clash).
def _match_out(
    me: m.RoommateProfile, my_university: int | None, row: Any, refs: dict[int, NeighborhoodRef],
    wanted: Wanted | None = None, keep_dealbreakers: bool = False,
) -> RoommateMatch | None:
    other: m.RoommateProfile = row.RoommateProfile
    result = compatibility(
        me, other, same_university=my_university is not None and my_university == row.university_id, wanted=wanted
    )
    if result.dealbreakers and not keep_dealbreakers:
        return None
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


# SQL condition: hide people I blocked AND people who blocked me.
def _not_blocked(viewer_id: uuid.UUID):  # type: ignore[no-untyped-def]
    """Neither user has blocked the other."""
    return ~exists().where(
        or_(
            and_(m.Block.blocker_id == viewer_id, m.Block.blocked_id == m.User.id),
            and_(m.Block.blocker_id == m.User.id, m.Block.blocked_id == viewer_id),
        )
    )


# My own roommate profile, or None if I haven't made one.
async def _my_profile(session: SessionDep, user_id: uuid.UUID) -> m.RoommateProfile | None:
    return await session.get(m.RoommateProfile, user_id, populate_existing=True)


# GET MY ROOMMATE PROFILE (404 if I haven't created one — the app then shows "create profile").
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


# SAVE MY ROOMMATE PROFILE: students only. Checks the neighborhoods exist and that a linked
# listing is really mine. Then "upsert": INSERT if new, UPDATE if it already exists.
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


# DELETE MY ROOMMATE PROFILE (I disappear from the roommate search).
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


# SEARCH ROOMMATES (Roommates tab):
#  1) I need a roommate profile first (to compare with — it holds my own habits).
#  2) Find active profiles of other students: same gender, not banned, not blocked.
#     (+ this search's filters: their situation, an area they like, same university)
#  3) Calculate the compatibility score with each one, using this search's criteria.
#     People who clash with a trait I asked for are left out.
#  4) Sort best match first, and return one page.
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
    if params.sameUniversity:
        # Without a university of my own there is nobody "at my university".
        query = query.where(m.User.university_id == viewer.university_id if viewer.university_id is not None else false())

    rows = (await session.execute(query.limit(1000))).all()
    refs = await _neighborhood_refs(session, {i for r in rows for i in r.RoommateProfile.preferred_neighborhood_ids})
    wanted = _wanted(params)
    matches = [match for row in rows if (match := _match_out(me, viewer.university_id, row, refs, wanted)) is not None]
    if params.minScore is not None:
        matches = [match for match in matches if match.score >= params.minScore]
    matches.sort(key=lambda match: (-match.score, -match.profile.updatedAt.timestamp()))

    return RoommatePage(
        items=matches[params.offset : params.offset + params.limit],
        total=len(matches),
        limit=params.limit,
        offset=params.offset,
    )


# HOW MANY students fit (PUBLIC): lets guests and students without a roommate profile see that the
# finder is worth joining, WITHOUT revealing anyone. Only two numbers come back.
# Signed-in students only count people they could actually be matched with (same gender, not blocked).
@router.get(
    "/roommates/preview",
    operation_id="previewRoommates",
    summary="How many students are looking for a roommate (counts only; open to guests)",
    responses=error_responses(400, 401, 403),
)
async def preview_roommates(
    params: Annotated[RoommatePreviewParams, Query()], user_id: OptionalUserId, session: SessionDep
) -> RoommatePreview:
    # Declared before /roommates/{userId} so "preview" isn't read as an id.
    base = (
        select(func.count())
        .select_from(m.RoommateProfile)
        .join(m.User, m.User.id == m.RoommateProfile.user_id)
        .where(m.RoommateProfile.is_active.is_(True), m.User.role == "student", m.User.is_banned.is_(False))
    )
    if user_id is not None:
        viewer = await active_user(session, user_id)
        my_gender = await session.scalar(select(m.User.gender).where(m.User.id == viewer.id))
        base = base.where(m.User.id != viewer.id, m.User.gender == my_gender, _not_blocked(viewer.id))

    matching = base
    if params.situation:
        matching = matching.where(m.RoommateProfile.situation == params.situation)
    # Budget ranges overlap (a missing end means "no limit").
    if params.budgetMin is not None:
        matching = matching.where(m.RoommateProfile.budget_max >= params.budgetMin)
    if params.budgetMax is not None:
        matching = matching.where(m.RoommateProfile.budget_min <= params.budgetMax)
    # Likes one of my areas, or has no area preference at all.
    if params.areaIds:
        matching = matching.where(
            or_(
                m.RoommateProfile.preferred_neighborhood_ids.overlap(params.areaIds),
                func.cardinality(m.RoommateProfile.preferred_neighborhood_ids) == 0,
            )
        )
    if params.universityId is not None:
        matching = matching.where(m.User.university_id == params.universityId)
    # Leave out the people the real search would hide as dealbreakers (same rules as matching.py),
    # so the number a guest sees is the number of matches they get after signing up.
    profile = m.RoommateProfile
    if params.smoking == "no":
        matching = matching.where(profile.smoking == "no")
    elif params.smoking == "outside":
        matching = matching.where(profile.smoking != "yes")
    if params.sleepSchedule:
        matching = matching.where(profile.sleep_schedule != ("late" if params.sleepSchedule == "early" else "early"))
    if params.minCleanliness:
        matching = matching.where(profile.cleanliness >= params.minCleanliness - 1)
    if params.guests == "rarely":
        matching = matching.where(profile.guests != "often")
    if params.noPets:
        matching = matching.where(profile.pets == "no")

    return RoommatePreview(
        activeStudents=await session.scalar(base) or 0,
        matching=await session.scalar(matching) or 0,
    )


# ONE ROOMMATE'S PAGE: their profile + our score and reasons (same rules as the search).
# Accepts the same criteria as the search, so the score here matches the one on the results card.
@router.get(
    "/roommates/{userId}",
    operation_id="getRoommate",
    summary="One student's roommate profile and how well you match",
    responses=error_responses(400, 401, 404),
)
async def get_roommate(
    userId: uuid.UUID, criteria: Annotated[RoommateCriteria, Query()], user_id: CurrentUserId, session: SessionDep
) -> RoommateMatch:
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
    match = _match_out(me, viewer.university_id, row, refs, _wanted(criteria), keep_dealbreakers=True)
    assert match is not None
    return match
