"""Small helpers shared by the rental routers (scheduling, applications/offers/agreements, platform)."""

import datetime as dt
import uuid

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from . import models as m
from .errors import ApiError
from .schemas import UserRef
from .scheduling import TZ

NOT_FOUND = ApiError(404, "NOT_FOUND", "We couldn't find that.")
FORBIDDEN = ApiError(403, "FORBIDDEN", "You can't do that.")
OPEN_VIEWING = ("pending", "confirmed", "reschedule_requested")


def utcnow() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def aware(value: dt.datetime) -> dt.datetime:
    """A time without a zone from a client is read as Baghdad local time."""
    return value if value.tzinfo else value.replace(tzinfo=TZ)


def money(amount: int, currency: str) -> str:
    return f"{amount:,} {currency}"


def when_local(value: dt.datetime) -> str:
    return value.astimezone(TZ).strftime("%a %d %b, %H:%M")


def require_role(viewer, role: str, message: str):  # type: ignore[no-untyped-def]
    if viewer.role != role:
        raise ApiError(403, "WRONG_ROLE", message)


async def user_refs(session: AsyncSession, ids: set[uuid.UUID]) -> dict[uuid.UUID, UserRef]:
    rows = (await session.execute(select(m.User.id, m.User.full_name, m.User.role).where(m.User.id.in_(ids)))).all()
    return {r.id: UserRef(id=r.id, fullName=r.full_name, role=r.role) for r in rows}


async def assert_not_blocked(session: AsyncSession, a: uuid.UUID, b: uuid.UUID) -> None:
    """Blocking someone in chat also stops every rental action between the two people."""
    blocked = await session.scalar(
        select(func.count()).select_from(m.Block).where(
            or_(
                and_(m.Block.blocker_id == a, m.Block.blocked_id == b),
                and_(m.Block.blocker_id == b, m.Block.blocked_id == a),
            )
        )
    )
    if blocked:
        raise ApiError(403, "BLOCKED", "You can't do this with that person.")
