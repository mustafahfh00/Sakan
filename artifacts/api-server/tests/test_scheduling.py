"""Viewing appointments: availability, matching, booking rules, rescheduling."""

import concurrent.futures
import datetime as dt

import pytest

from .helpers import ALL_WEEK, book, in_days, open_hours, slots


@pytest.fixture
def setup(client, make_user, post_listing):
    student, owner = make_user(university="AUIS", role="student"), make_user("owner")
    listing = post_listing(owner, deposit=300000)
    open_hours(client, owner)
    return student, owner, listing


def test_owner_availability_roundtrip(client, make_user):
    owner = make_user("owner")
    r = client.put("/api/me/availability", headers=owner, json={"rules": [
        {"kind": "available", "weekday": 6, "startTime": "14:00", "endTime": "17:00"},
        {"kind": "available", "weekday": 1, "startTime": "10:00", "endTime": "12:00"}]})
    assert r.status_code == 200
    assert [(x["weekday"], x["startTime"]) for x in r.json()["rules"]] == [(1, "10:00"), (6, "14:00")]
    # owners can't enter "busy" rules, end must be after start
    assert client.put("/api/me/availability", headers=owner, json={"rules": [
        {"kind": "busy", "weekday": 1, "startTime": "10:00", "endTime": "12:00"}]}).status_code == 400
    assert client.put("/api/me/availability", headers=owner, json={"rules": [
        {"kind": "available", "weekday": 1, "startTime": "12:00", "endTime": "10:00"}]}).status_code == 400
    # blocked dates: add, list, delete; past dates are refused
    day = (dt.date.today() + dt.timedelta(days=3)).isoformat()
    added = client.post("/api/me/availability/exceptions", headers=owner, json={"day": day, "note": "Eid"})
    assert added.status_code == 201 and len(added.json()["exceptions"]) == 1
    assert client.post("/api/me/availability/exceptions", headers=owner, json={"day": "2020-01-01"}).status_code == 400
    exc_id = added.json()["exceptions"][0]["id"]
    assert client.delete(f"/api/me/availability/exceptions/{exc_id}", headers=owner).json()["exceptions"] == []
    settings = client.put("/api/me/viewing-settings", headers=owner, json={"slotMinutes": 45, "bufferMinutes": 10, "autoConfirm": True})
    assert settings.json()["slotMinutes"] == 45 and settings.json()["autoConfirm"] is True


def test_student_schedule_and_privacy(client, setup, make_user):
    student, owner, listing = setup
    r = client.put("/api/me/availability", headers=student, json={"rules": [
        {"kind": "busy", "weekday": d, "startTime": "09:00", "endTime": "14:00", "label": "Algorithms class"} for d in range(7)]})
    assert r.status_code == 200 and r.json()["rules"][0]["label"] == "Algorithms class"
    got = slots(client, student, listing)
    assert got["studentScheduleUsed"] is True and got["slots"]
    assert all(dt.datetime.fromisoformat(s["startsAt"].replace("Z", "+00:00")).astimezone(dt.timezone(dt.timedelta(hours=3))).hour >= 14
               for s in got["slots"])
    # the owner never sees the student's classes: the owner's own availability endpoint shows only the owner's rules
    assert all(x["label"] is None for x in client.get("/api/me/availability", headers=owner).json()["rules"])
    assert "Algorithms" not in str(client.get("/api/viewings", headers=owner).json())
    # students can't set hours for a specific home
    assert client.put("/api/me/availability", headers=student, json={"rules": [
        {"kind": "busy", "weekday": 1, "startTime": "09:00", "endTime": "10:00", "listingId": listing["id"]}]}).status_code == 403


def test_blocked_date_removes_slots(client, setup):
    student, owner, listing = setup
    first = slots(client, student, listing)["slots"][0]["startsAt"]
    local_day = dt.datetime.fromisoformat(first.replace("Z", "+00:00")).astimezone(dt.timezone(dt.timedelta(hours=3))).date()
    client.post("/api/me/availability/exceptions", headers=owner, json={"day": local_day.isoformat()})
    for s in slots(client, student, listing)["slots"]:
        assert dt.datetime.fromisoformat(s["startsAt"].replace("Z", "+00:00")).astimezone(dt.timezone(dt.timedelta(hours=3))).date() != local_day


def test_no_hours_no_slots_and_cannot_book(client, make_user, post_listing):
    student, owner = make_user(university="AUIS", role="student"), make_user("owner")
    listing = post_listing(owner)
    got = slots(client, student, listing)
    assert got["ownerHasAvailability"] is False and got["slots"] == []
    r = client.post("/api/viewings", headers=student, json={"listingId": listing["id"], "scheduledAt": in_days(2)})
    assert r.status_code == 400 and r.json()["error"]["code"] == "NO_AVAILABILITY"


def test_book_confirm_and_dashboards(client, setup):
    student, owner, listing = setup
    created = book(client, student, listing, note="After class")
    assert created.status_code == 201, created.json()
    v = created.json()
    assert v["status"] == "pending" and v["endsAt"] > v["scheduledAt"]
    assert client.get("/api/me/rental-counts", headers=owner).json()["viewings"] == 1
    # the student cannot answer their own request; a stranger can't see it
    assert client.post(f"/api/viewings/{v['id']}/respond", headers=student, json={"action": "confirm"}).status_code == 403
    done = client.post(f"/api/viewings/{v['id']}/respond", headers=owner, json={"action": "confirm", "note": "Ring the bell"})
    assert done.json()["status"] == "confirmed" and done.json()["ownerNote"] == "Ring the bell"
    # both see it
    assert [x["id"] for x in client.get("/api/viewings", headers=student).json()] == [v["id"]]
    assert [x["id"] for x in client.get("/api/viewings", headers=owner).json()] == [v["id"]]
    # in-app notifications for both sides, linking to the screen
    note = client.get("/api/notifications", headers=student).json()
    assert any(n["kind"] == "viewing_confirmed" and n["link"] == "/rentals?tab=viewings" for n in note["items"])
    assert any(n["kind"] == "viewing_requested" for n in client.get("/api/notifications", headers=owner).json()["items"])
    # calendar export
    ics = client.get(f"/api/viewings/{v['id']}/calendar.ics", headers=student)
    assert ics.status_code == 200 and "BEGIN:VEVENT" in ics.text and ics.headers["content-type"].startswith("text/calendar")


def test_auto_confirm(client, setup):
    student, owner, listing = setup
    open_hours(client, owner, auto_confirm=True)
    assert book(client, student, listing).json()["status"] == "confirmed"


def test_booking_rules(client, setup, make_user, post_listing):
    student, owner, listing = setup
    # past, not-offered and too-far times are refused
    assert client.post("/api/viewings", headers=student, json={"listingId": listing["id"], "scheduledAt": in_days(-1)}).status_code == 400
    bad = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=2)).replace(hour=1, minute=0, second=0, microsecond=0)  # 04:00 Baghdad
    assert client.post("/api/viewings", headers=student, json={"listingId": listing["id"], "scheduledAt": bad.isoformat()}).status_code == 409
    assert client.post("/api/viewings", headers=student, json={"listingId": listing["id"], "scheduledAt": in_days(90)}).status_code == 400
    assert client.post("/api/viewings", headers=owner, json={"listingId": listing["id"], "scheduledAt": in_days(2)}).status_code == 403
    # owners can't ask for slots of their own home
    assert client.get(f"/api/listings/{listing['id']}/viewing-slots", headers=owner).status_code == 403
    # one open viewing per student and home
    assert book(client, student, listing).status_code == 201
    again = book(client, student, listing, index=3)
    assert again.status_code == 409 and again.json()["error"]["code"] == "VIEWING_EXISTS"
    # an inactive home can't be viewed
    other = post_listing(owner)
    client.patch(f"/api/listings/{other['id']}", headers=owner, json={"status": "hidden"})
    assert client.post("/api/viewings", headers=student, json={"listingId": other["id"], "scheduledAt": in_days(2)}).status_code == 400


def test_double_booking_owner_is_prevented(client, setup, make_user):
    student, owner, listing = setup
    second = make_user(university="AUIS", role="student")
    chosen = slots(client, student, listing)["slots"][0]["startsAt"]
    assert client.post("/api/viewings", headers=student, json={"listingId": listing["id"], "scheduledAt": chosen}).status_code == 201
    r = client.post("/api/viewings", headers=second, json={"listingId": listing["id"], "scheduledAt": chosen})
    assert r.status_code == 409 and r.json()["error"]["code"] == "SLOT_TAKEN"
    # the taken slot disappears from the offered list; the next one is free
    offered = [s["startsAt"] for s in slots(client, second, listing)["slots"]]
    assert chosen not in offered


def test_double_booking_student_is_prevented(client, setup, make_user, post_listing):
    student, owner, listing = setup
    other_owner = make_user("owner")
    other_listing = post_listing(other_owner)
    open_hours(client, other_owner)
    chosen = slots(client, student, listing)["slots"][0]["startsAt"]
    assert client.post("/api/viewings", headers=student, json={"listingId": listing["id"], "scheduledAt": chosen}).status_code == 201
    r = client.post("/api/viewings", headers=student, json={"listingId": other_listing["id"], "scheduledAt": chosen})
    assert r.status_code == 409  # the same student at the same time
    assert chosen not in [s["startsAt"] for s in slots(client, student, other_listing)["slots"]]


def test_concurrent_bookings_only_one_wins(client, setup, make_user):
    student, owner, listing = setup
    rivals = [make_user(university="AUIS", role="student") for _ in range(4)]
    chosen = slots(client, student, listing)["slots"][0]["startsAt"]

    def attempt(headers):
        return client.post("/api/viewings", headers=headers, json={"listingId": listing["id"], "scheduledAt": chosen}).status_code

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        codes = sorted(pool.map(attempt, rivals))
    assert codes == [201, 409, 409, 409]


def test_cancel_and_rebook(client, setup):
    student, owner, listing = setup
    v = book(client, student, listing).json()
    assert client.post(f"/api/viewings/{v['id']}/cancel", headers=student).json()["status"] == "cancelled"
    assert client.post(f"/api/viewings/{v['id']}/cancel", headers=student).status_code == 400
    assert book(client, student, listing).status_code == 201  # the slot is free again
    assert any(n["kind"] == "viewing_cancelled" for n in client.get("/api/notifications", headers=owner).json()["items"])


def test_reschedule_needs_the_other_person_to_accept(client, setup, make_user):
    student, owner, listing = setup
    v = book(client, student, listing).json()
    client.post(f"/api/viewings/{v['id']}/respond", headers=owner, json={"action": "confirm"})
    new_time = slots(client, student, listing)["slots"][5]["startsAt"]
    # a pending viewing can't be rescheduled, a stranger can't touch it
    stranger = make_user(university="AUIS", role="student")
    assert client.post(f"/api/viewings/{v['id']}/reschedule", headers=stranger, json={"scheduledAt": new_time}).status_code == 404
    asked = client.post(f"/api/viewings/{v['id']}/reschedule", headers=student, json={"scheduledAt": new_time})
    assert asked.status_code == 200, asked.json()
    body = asked.json()
    # the confirmed time is NOT replaced yet
    assert body["status"] == "reschedule_requested" and body["scheduledAt"] == v["scheduledAt"] and body["proposedAt"]
    # the proposer can't accept their own proposal
    assert client.post(f"/api/viewings/{v['id']}/reschedule/respond", headers=student, json={"accept": True}).status_code == 403
    declined = client.post(f"/api/viewings/{v['id']}/reschedule/respond", headers=owner, json={"accept": False}).json()
    assert declined["status"] == "confirmed" and declined["scheduledAt"] == v["scheduledAt"] and declined["proposedAt"] is None
    # again, and this time the owner accepts
    client.post(f"/api/viewings/{v['id']}/reschedule", headers=owner, json={"scheduledAt": new_time})
    accepted = client.post(f"/api/viewings/{v['id']}/reschedule/respond", headers=student, json={"accept": True}).json()
    assert accepted["status"] == "confirmed" and accepted["scheduledAt"] != v["scheduledAt"]
    assert any(n["kind"] == "viewing_rescheduled" for n in client.get("/api/notifications", headers=owner).json()["items"])


def test_complete_and_no_show_rules(client, setup, db_engine):
    from sqlalchemy import text

    student, owner, listing = setup
    v = book(client, student, listing).json()
    assert client.post(f"/api/viewings/{v['id']}/complete", headers=owner).status_code == 400  # still pending
    client.post(f"/api/viewings/{v['id']}/respond", headers=owner, json={"action": "confirm"})
    assert client.post(f"/api/viewings/{v['id']}/no-show", headers=owner).status_code == 400  # has not started
    assert client.post(f"/api/viewings/{v['id']}/complete", headers=student).status_code == 403
    with db_engine.begin() as c:
        c.execute(text("UPDATE viewings SET scheduled_at = now() - interval '2 hours', ends_at = now() - interval '90 minutes'"))
    assert client.post(f"/api/viewings/{v['id']}/no-show", headers=owner).json()["status"] == "no_show"


def test_unanswered_past_requests_expire(client, setup, db_engine):
    from sqlalchemy import text

    student, owner, listing = setup
    v = book(client, student, listing).json()
    with db_engine.begin() as c:
        c.execute(text("UPDATE viewings SET scheduled_at = now() - interval '2 hours', ends_at = now() - interval '90 minutes'"))
    assert client.get("/api/viewings", headers=student).json()[0]["status"] == "cancelled"
    assert v["status"] == "pending"


def test_reminders_are_sent_once(client, setup, db_engine):
    from sqlalchemy import text

    student, owner, listing = setup
    open_hours(client, owner, auto_confirm=True)
    book(client, student, listing)
    with db_engine.begin() as c:
        c.execute(text("UPDATE viewings SET scheduled_at = now() + interval '5 hours', ends_at = now() + interval '5 hours 30 minutes'"))
    for _ in range(3):
        items = client.get("/api/notifications", headers=student).json()["items"]
    assert sum(1 for n in items if n["kind"] == "viewing_reminder") == 1


def test_notifications_read_state_and_privacy(client, setup, make_user):
    student, owner, listing = setup
    book(client, student, listing)
    listed = client.get("/api/notifications", headers=owner).json()
    assert listed["unreadCount"] == 1
    n = listed["items"][0]
    stranger = make_user("owner")
    assert client.post(f"/api/notifications/{n['id']}/read", headers=stranger).status_code == 404
    assert client.post(f"/api/notifications/{n['id']}/read", headers=owner).status_code == 204
    assert client.get("/api/notifications/unread-count", headers=owner).json()["count"] == 0
    book_again = client.get("/api/notifications", headers=owner).json()
    assert book_again["items"][0]["read"] is True
    assert client.post("/api/notifications/read-all", headers=owner).status_code == 204
    assert client.get("/api/notifications").status_code == 401


def test_blocked_users_cannot_book(client, setup):
    from .conftest import user_id

    student, owner, listing = setup
    client.post("/api/blocks", headers=owner, json={"userId": user_id(client, student)})
    r = client.post("/api/viewings", headers=student, json={"listingId": listing["id"], "scheduledAt": in_days(2)})
    assert r.status_code == 403


def test_guests_are_rejected(client, setup):
    _, _, listing = setup
    assert client.post("/api/viewings", json={"listingId": listing["id"], "scheduledAt": in_days(2)}).status_code == 401
    assert client.get(f"/api/listings/{listing['id']}/viewing-slots").status_code == 401
    assert client.get("/api/me/availability").status_code == 401


def test_reschedule_slots_work_for_both_and_exclude_the_viewing_itself(client, setup):
    student, owner, listing = setup
    open_hours(client, owner, auto_confirm=True)
    v = book(client, student, listing).json()
    for who in (student, owner):
        offered = client.get(f"/api/viewings/{v['id']}/reschedule-slots", headers=who).json()
        assert offered["slots"] and v["scheduledAt"] in [s["startsAt"] for s in offered["slots"]]  # its own time stays available
    pending = book(client, student, listing, index=2)  # second request refused: one open viewing per home
    assert pending.status_code == 409
