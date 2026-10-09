import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .errors import ApiError
from .models import University, User
from .schemas import UserProfile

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


async def load_profile(session: AsyncSession, user_id: uuid.UUID) -> UserProfile | None:
    row = (await session.execute(_PROFILE_QUERY.where(User.id == user_id))).mappings().one_or_none()
    return UserProfile.model_validate(dict(row)) if row else None


async def university_exists(session: AsyncSession, university_id: int) -> bool:
    found = await session.scalar(select(University.id).where(University.id == university_id))
    return found is not None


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
