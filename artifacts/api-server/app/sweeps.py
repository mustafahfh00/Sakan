"""Housekeeping that runs when someone opens a list screen (no background worker needed for the prototype).

  - past viewing requests nobody answered are cancelled;
  - applications nobody answered before their expiry date become "expired";
  - offers past their expiry date become "expired" (the application goes back to "under review");
  - reminders: a confirmed viewing within 24 hours, a rent payment due within 3 days.
Every notification uses a dedupe key, so running this many times never repeats a notification.
"""

import datetime as dt
import uuid

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from . import models as m
from .notifications import push, record
from .rental_common import utcnow, when_local


async def run_sweeps(session: AsyncSession, user_id: uuid.UUID) -> None:
    now = utcnow()
    changed = False

    # Viewings whose time passed without an answer.
    stale = (
        await session.execute(
            select(m.Viewing).where(m.Viewing.status.in_(["pending", "reschedule_requested"]), m.Viewing.scheduled_at < now,
                                    (m.Viewing.student_id == user_id) | (m.Viewing.owner_id == user_id))
        )
    ).scalars().all()
    for v in stale:
        v.status, v.proposed_at, v.proposed_by, v.updated_at = "cancelled", None, None, now
        await record(session, listing_id=v.listing_id, student_id=v.student_id, owner_id=v.owner_id, subject_type="viewing",
                     subject_id=v.id, kind="viewing_expired", line="Viewing request expired without an answer")
        changed = True

    # Offers past their expiry.
    offers = (
        await session.execute(
            select(m.Offer).where(m.Offer.status == "pending", m.Offer.expires_at < now,
                                  (m.Offer.student_id == user_id) | (m.Offer.owner_id == user_id))
        )
    ).scalars().all()
    for o in offers:
        o.status, o.responded_at = "expired", now
        app = await session.get(m.Application, o.application_id)
        if app is not None and app.status == "offer_received":
            app.status, app.updated_at = "under_review", now
        await record(session, listing_id=o.listing_id, student_id=o.student_id, owner_id=o.owner_id, subject_type="offer",
                     subject_id=o.id, kind="offer_expired", line=f"Offer v{o.version} expired")
        for who in (o.student_id, o.owner_id):
            await push(session, who, "offer_expired", "Offer expired", "The rental offer was not answered in time.",
                       f"/applications/{o.application_id}", dedupe=f"offer-expired:{o.id}")
        changed = True

    # Applications nobody handled.
    apps = (
        await session.execute(
            select(m.Application).where(
                m.Application.status.in_(["submitted", "under_review", "clarification_requested"]),
                m.Application.expires_at < now, (m.Application.student_id == user_id) | (m.Application.owner_id == user_id))
        )
    ).scalars().all()
    for a in apps:
        a.status, a.updated_at = "expired", now
        await record(session, listing_id=a.listing_id, student_id=a.student_id, owner_id=a.owner_id, subject_type="application",
                     subject_id=a.id, kind="application_expired", line="Application expired")
        for who in (a.student_id, a.owner_id):
            await push(session, who, "application_expired", "Application expired", "It was not answered in time.",
                       f"/applications/{a.id}", dedupe=f"application-expired:{a.id}")
        changed = True

    # Reminders.
    soon = (
        await session.execute(
            select(m.Viewing).where(m.Viewing.status == "confirmed", m.Viewing.scheduled_at > now,
                                    m.Viewing.scheduled_at < now + dt.timedelta(hours=24),
                                    (m.Viewing.student_id == user_id) | (m.Viewing.owner_id == user_id))
        )
    ).scalars().all()
    for v in soon:
        listing = await session.get(m.Listing, v.listing_id)
        await push(session, user_id, "viewing_reminder", "Viewing coming up",
                   f"{listing.title if listing else 'Home'} · {when_local(v.scheduled_at)}", "/rentals?tab=viewings",
                   dedupe=f"viewing-reminder:{v.id}:{user_id}")
    due = (
        await session.execute(
            select(m.Payment, m.Contract).join(m.Contract, m.Contract.id == m.Payment.contract_id)
            .where(m.Contract.student_id == user_id, m.Contract.status == "active", m.Payment.status == "due",
                   m.Payment.due_date <= now.date() + dt.timedelta(days=3))
        )
    ).all()
    for payment, contract in due:
        await push(session, user_id, "payment_due", "Payment due soon", f"{payment.label} · due {payment.due_date:%d %b}",
                   f"/contracts/{contract.id}", dedupe=f"payment-due:{payment.id}")
    await session.commit()
