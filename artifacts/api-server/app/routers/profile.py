"""My profile.

    GET   /api/me → my profile (the app calls this on start to know who is logged in)
    PATCH /api/me → change my name, phone, university, bio, language, phone visibility
"""

import logging

from fastapi import APIRouter
from sqlalchemy import func, select, update

from ..dependencies import CurrentUserId, SessionDep
from ..errors import ApiError, error_responses
from ..models import User
from ..profiles import load_profile, university_exists
from ..schemas import ProfileUpdate, UserProfile

logger = logging.getLogger("sakan")
router = APIRouter(prefix="/me", tags=["profile"])

PROFILE_NOT_FOUND = ApiError(404, "PROFILE_NOT_FOUND", "This account could not be found.")

# API field name -> users table column
COLUMNS = {
    "fullName": "full_name",
    "phone": "phone",
    "universityId": "university_id",
    "phoneVisible": "phone_visible",
    "bio": "bio",
    "language": "language",
}


# GET MY PROFILE. `user_id: CurrentUserId` means: you must be logged in (else 401).
@router.get("", operation_id="getMe", summary="Get the current profile", responses=error_responses(401, 403, 404))
async def get_me(user_id: CurrentUserId, session: SessionDep) -> UserProfile:
    profile = await load_profile(session, user_id)
    if profile is None:
        raise PROFILE_NOT_FOUND
    # A banned user gets 403, and the app logs them out.
    if profile.isBanned:
        raise ApiError(403, "ACCOUNT_BANNED", "This account has been restricted.")
    return profile


# UPDATE MY PROFILE: only the fields the app sent are changed.
@router.patch(
    "", operation_id="updateMe", summary="Update the current profile", responses=error_responses(400, 401, 404)
)
async def update_me(body: ProfileUpdate, user_id: CurrentUserId, session: SessionDep) -> UserProfile:
    current = (
        await session.execute(select(User.role, User.university_id).where(User.id == user_id))
    ).one_or_none()
    if current is None:
        raise PROFILE_NOT_FOUND

    # Only the fields that were actually sent (exclude_unset).
    changes = body.model_dump(exclude_unset=True)
    # A student can change university, but can't remove it; and it must be a real one.
    if "universityId" in changes:
        next_university_id = changes["universityId"]
        if current.role == "student" and next_university_id is None:
            raise ApiError(400, "UNIVERSITY_REQUIRED", "Students must choose a university.")
        if next_university_id is not None and not await university_exists(session, next_university_id):
            raise ApiError(400, "INVALID_UNIVERSITY", "Choose a listed university.")

    # Save the changes (SQL UPDATE) and record when.
    values = {COLUMNS[field]: value for field, value in changes.items()}
    await session.execute(update(User).where(User.id == user_id).values(**values, updated_at=func.now()))
    await session.commit()

    # Answer with the updated profile.
    profile = await load_profile(session, user_id)
    if profile is None:
        raise PROFILE_NOT_FOUND
    logger.info("Profile updated", extra={"user_id": str(user_id)})
    return profile
