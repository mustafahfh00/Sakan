"""Small helpers about users, shared by several routers."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .errors import ApiError
from .models import University, User
from .schemas import UserProfile

# The SQL query that loads one user's profile, plus the name of their university.
# ".label(...)" renames columns to the names the app expects (e.g. full_name → fullName).
# "outerjoin" = also works for owners, who have no university.
_PROFILE_QUERY = (
    select(
        User.id,
        User.role,
        User.full_name.label("fullName"),
        User.email,
        User.phone,
        User.phone_visible.label("phoneVisible"),
        User.gender,
        User.university_id.label("universityId"),
        University.name_en.label("universityName"),
        User.avatar_url.label("avatarUrl"),
        User.bio,
        User.language,
        User.is_banned.label("isBanned"),
        User.created_at.label("createdAt"),
    )
    .select_from(User)
    .outerjoin(University, User.university_id == University.id)
)


# Loads a user's full profile (used by GET /api/me and after login). None if the user doesn't exist.
async def load_profile(session: AsyncSession, user_id: uuid.UUID) -> UserProfile | None:
    row = (await session.execute(_PROFILE_QUERY.where(User.id == user_id))).mappings().one_or_none()
    return UserProfile.model_validate(dict(row)) if row else None


# True if a university with this id exists (checked when a student registers).
async def university_exists(session: AsyncSession, university_id: int) -> bool:
    found = await session.scalar(select(University.id).where(University.id == university_id))
    return found is not None


# Loads the logged-in user and makes sure they're allowed to act:
# deleted account → 404, banned account → 403 "This account has been restricted."
# Most endpoints call this first.
async def active_user(session: AsyncSession, user_id: uuid.UUID):
    """The signed-in user's id, role and university; 404/403 if deleted or banned."""
    row = (
        await session.execute(
            select(User.id, User.role, User.university_id, User.is_banned).where(User.id == user_id)
        )
    ).one_or_none()
    if row is None:
        raise ApiError(404, "PROFILE_NOT_FOUND", "This account could not be found.")
    if row.is_banned:
        raise ApiError(403, "ACCOUNT_BANNED", "This account has been restricted.")
    return row
