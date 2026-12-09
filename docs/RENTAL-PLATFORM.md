# Sakan: Viewing, Application, Offer and Agreement Platform

This document covers the "Major Functional Expansion": scheduling, structured applications, versioned offers,
agreements, rental records, dashboards and notifications.

## 1. Journey summary

1. **Find** a home, save it (heart), compare 2-3 saved homes.
2. **Viewing**: pick one of the times the owner really offers, already matched to the student's own schedule.
   The owner confirms (or bookings are automatic). Either side can suggest another time; the other must accept.
3. **Apply**: structured form, a review step, then send. No money is involved.
4. **Review**: the owner reviews, asks a question, declines, or sends an **offer**.
5. **Offer**: the student accepts, declines or asks for changes. A change creates a new offer version.
6. **Agreement**: both acknowledge the *same version*. Terms are then locked, the home is marked rented (or the
   occupancy is raised for shared rooms), a payment schedule and a move-in checklist appear.
7. **Living there**: payment records (student reports, owner confirms), maintenance requests, reviews.

The listing page always shows the next step for the current student: Book a viewing / Apply / View my application /
Review the offer / View my rental. Every list screen has a "needs you" indicator, and "What happens next" is written
in plain words on each application.

## 2. Slot-matching algorithm (`app/scheduling.py`)

Pure function, no database access, fully unit tested (`tests/test_scheduling_algo.py`).

Inputs: owner weekly windows, slot length, buffer, minimum notice, horizon, owner blocked dates, the owner's open
viewings, the student's open viewings, the student's busy windows / free windows / blocked dates.

For every day in the horizon and every owner window the algorithm walks forward:

1. A candidate is `[start, start + slot)` and must fit completely inside the owner window.
2. It must start after *now + minimum notice* and inside the horizon.
3. It must not overlap another open viewing of the owner. Each existing viewing is widened by the buffer.
4. It must not overlap another open viewing of the student.
5. It must not overlap the student's busy windows, and the day must not be blocked (for either side).
6. If the student declared "free only" windows, the candidate must lie inside one.

If a candidate is valid it is emitted and the next start is `end + buffer`. Otherwise the start moves forward by
15 minutes and the check repeats. Owners only ever see the *result* (the times), never the student's schedule.

Times are stored in UTC. Baghdad is UTC+3 all year (no daylight saving), so the app shows `UTC + 3h` everywhere.

**Double-booking prevention** (does not rely on the UI):
- the owner's `users` row is locked `FOR UPDATE` while a viewing is booked or moved;
- partial unique indexes `viewings_owner_slot_unique` and `viewings_student_slot_unique` on the open statuses are a
  second line of defence; an `IntegrityError` becomes HTTP 409 `SLOT_TAKEN`;
- a concurrency test books the same slot from several threads and asserts exactly one wins.

## 3. Lifecycles

**Viewing**: `pending` → `confirmed` → `completed`.
Side exits: `declined` (owner), `cancelled` (either), `no_show` (owner, after the start time).
`confirmed` → `reschedule_requested` (either side proposes) → back to `confirmed` with the new time if the *other*
side accepts, or back to `confirmed` with the old time if they decline. A confirmed time is never replaced silently.
Open viewings nobody answered are cancelled once their time has passed.

**Application**: `submitted` → `under_review` → `offer_received` → `converted`.
Also `clarification_requested` (owner question, student reply returns it to review), and the ends `declined`,
`withdrawn`, `expired`. Each transition writes a history event. A student cannot have two open applications for one home.

**Offer**: `pending` → `accepted` | `declined` | `expired` | `withdrawn` | `superseded`
(plus `changes_requested`, after which the owner sends a new version; the older one becomes `superseded`).

**Agreement**: `pending_signature` → `active` → `ended`; `cancelled` at any time before active.
Each party acknowledges a *version* (`POST /contracts/{id}/sign` requires `version`). If the owner revises the terms
before both acknowledged, the version number rises and earlier acknowledgments no longer count.
A SHA-256 hash of the terms is stored with every acknowledgment. Once active the terms cannot be edited.
The PDF is a record of what both parties agreed in the app; it does **not** claim to be a legally enforceable contract.

**Rental record**: activation locks the listing row, checks capacity (an apartment can be rented once; shared and
private rooms respect `maxOccupants`), creates the deposit and rent payments and the move-in checklist, sets the
application to `converted`, and refreshes the listing status, all in one transaction.

## 4. Notifications

Stored per user (`notifications`), read/unread, with a `link` to the right screen. Duplicates are prevented by a
partial unique index on `(user_id, dedupe_key)`. Reminders (a viewing within 24 h, a payment due within 3 days) are
created lazily when a user opens a list, so no background worker is needed. There are no emails or push messages yet.

## 5. API summary (full contract: `lib/api-spec/openapi.yaml`, 88 paths)

| Area | Endpoints |
|---|---|
| Availability | `GET/PUT /me/availability`, `POST/DELETE /me/availability/exceptions`, `PUT /me/viewing-settings` |
| Viewings | `GET /listings/{id}/viewing-slots`, `POST/GET /viewings`, `POST /viewings/{id}/respond \| cancel \| reschedule \| reschedule/respond \| complete \| no-show`, `GET /viewings/{id}/reschedule-slots`, `GET /viewings/{id}/calendar.ics` |
| Applications | `POST/GET /applications`, `GET /applications/{id}`, `POST .../review \| clarify \| withdraw \| offers` |
| Offers | `POST /offers/{id}/respond \| withdraw` |
| Agreements | `GET /contracts`, `GET /contracts/{id}`, `POST .../sign \| revise \| cancel \| end`, `GET .../pdf` |
| Move-in / payments | `GET /contracts/{id}/movein`, `POST /movein/{id}/toggle`, `GET/POST /contracts/{id}/payments`, `POST /payments/{id}/report \| confirm` |
| Platform | `GET /notifications`, `/notifications/unread-count`, `POST /notifications/read-all`, `POST /notifications/{id}/read`, `GET /activity`, `GET /me/dashboard`, favorites, `GET /compare?ids=`, `GET/PUT /listings/{id}/checklist` |
| Private files | `POST /documents?purpose=`, `GET /documents/{id}` (permission checked) |

## 6. Files

Backend (`artifacts/api-server`): `app/scheduling.py`, `app/notifications.py`, `app/sweeps.py`, `app/pdf.py`,
`app/rental_common.py`, `app/schemas_rental.py`, `app/schemas_platform.py`, `app/routers/{scheduling,rental,platform,documents}.py`,
`migrations/versions/0006_rental_platform.py`, `scripts/demo_scenario.py`, tests `test_scheduling_algo.py`,
`test_scheduling.py`, `test_rental.py`, `helpers.py`.

Frontend (`artifacts/sakan`): `app/(main)/{availability,rentals,notifications,saved,compare}.tsx`,
`app/(main)/applications/[id].tsx`, `app/(main)/contracts/[id].tsx`, `app/(main)/listings/[id]/index.tsx`,
`components/{RentalSheets,RentalUI,AuthImage}.tsx`, `utils/{baghdad,downloadFile}.ts`.

## 7. Migration

```bash
cd artifacts/api-server
.venv/bin/alembic upgrade head      # applies 0006_rental_platform
.venv/bin/alembic downgrade -1      # reversible
.venv/bin/alembic check             # no drift between models and migrations
```

Existing data is preserved: old application statuses are mapped (pending→submitted, accepted→under_review,
rejected→declined, contracted→converted), old contracts get a reference number and terms hash, duplicate open
viewings are cancelled before the unique indexes are created.

## 8. Run it

```bash
# 1. database + API
cd artifacts/api-server && .venv/bin/alembic upgrade head
.venv/bin/uvicorn app.main:app --port 8080
# 2. web app
cd artifacts/sakan && EXPO_PUBLIC_API_URL=http://localhost:8080 pnpm exec expo start --web --port 8081
# 3. optional: play the whole journey with demo data
cd artifacts/api-server && .venv/bin/python scripts/demo_scenario.py
```

Demo accounts: `demo.owner@example.com` and `demo.student@example.com`, password `Passw0rd!x` (local only).
The scenario script is repeatable and creates a home called "DEMO: ..." if the owner has none.

## 9. Tests

Backend: `.venv/bin/python -m pytest -q` runs the full suite (algorithm, scheduling and concurrency, rental flow,
trust/private documents, auth, listings, contract). One test is skipped on purpose: the login rate limit, which is
disabled for development. Frontend: `pnpm exec tsc --noEmit` and `pnpm run typecheck:libs` both pass.
The screens were verified by type-checking and bundling only, not by an automated UI test.

## 10. Supervisor demo script (about 8 minutes)

1. Owner: *Availability* → set hours, 30 min visits, approval required. Mention times are Baghdad time.
2. Student: *My schedule* → add classes. Open a home → *Request a viewing*: only times that fit both sides appear.
3. Owner: bell shows a notification → *Manage rentals* → confirm. Student: *Suggest another time* → owner accepts.
   Point out the confirmed time never changed until accepted.
4. Student: *Apply* (show the review step). Owner: ask a question, student answers, owner sends an offer.
5. Student: *Ask for changes* → owner sends version 2 → student accepts.
6. Both: open the agreement, acknowledge the same version. Show the locked terms, the PDF and the "not a legal
   contract" notice. The home is now rented; try applying again to show capacity rules.
7. Student: report a payment → owner confirms. Show the move-in checklist, a maintenance request, the dashboard timeline.
8. Save two homes and open *Compare*.

## 11. Known limitations

- No email, SMS or push notifications; in-app only.
- No external calendar sync; a `.ics` file can be downloaded on web only.
- The PDF is generated with core fonts, so Arabic and Kurdish text prints as "?". PDF and `.ics` download work on web only.
- No online payments: payments are records only (student reports, owner confirms).
- Owners set one set of viewing hours for all homes (the API also supports per-home hours).
- An active agreement cannot be amended; terms are locked.
- Reminders and expiries run when a user opens a screen, not on a timer.
- "Owner-stated" facts such as rules and estimated bills are not verified by the platform.
- The agreement is a record inside the app, not a legally enforceable contract.
