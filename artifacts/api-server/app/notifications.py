"""In-app notifications and the shared activity timeline.

  push(...)   one notification for one user, with a link to the screen to open. A `dedupe` key makes the same
              event notify only once (e.g. "viewing-reminder:<id>").
  record(...) one line of history that BOTH the student and the owner see ("Viewing confirmed").

Notifications never contain phone numbers, document contents or money amounts beyond what the user already sees.
"""

import uuid

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from . import models as m


async def push(
    session: AsyncSession, user_id: uuid.UUID, kind: str, title: str, body: str | None = None,
    link: str | None = None, dedupe: str | None = None,
) -> None:
    values = {"id": uuid.uuid4(), "user_id": user_id, "kind": kind, "title": title[:160], "body": body[:500] if body else None,
              "link": link, "dedupe_key": dedupe}
    if dedupe is None:
        session.add(m.Notification(**values))
        return
    await session.execute(
        pg_insert(m.Notification).values(**values).on_conflict_do_nothing(
            index_elements=["user_id", "dedupe_key"], index_where=text("dedupe_key IS NOT NULL")
        )
    )


async def record(
    session: AsyncSession, *, listing_id: uuid.UUID | None, student_id: uuid.UUID, owner_id: uuid.UUID,
    subject_type: str, subject_id: uuid.UUID, kind: str, line: str,
) -> None:
    session.add(
        m.ActivityEvent(
            id=uuid.uuid4(), listing_id=listing_id, student_id=student_id, owner_id=owner_id,
            subject_type=subject_type, subject_id=subject_id, kind=kind, text=line[:300],
        )
    )
