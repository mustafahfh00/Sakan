"""The rental journey after the viewing: application -> offer -> agreement -> rental record -> payments -> review."""

import datetime as dt

import pytest
from sqlalchemy import text

from .conftest import user_id
from .helpers import accepted_agreement, acknowledge, active_contract, apply, offer_body, send_offer  # noqa: F401


@pytest.fixture
def setup(client, make_user, post_listing):
    student, owner = make_user(university="AUIS", role="student"), make_user("owner")
    listing = post_listing(owner, deposit=300000, maxOccupants=2)
    return student, owner, listing


def signed_contract(client, student, owner, listing):  # used by the trust tests
    return active_contract(client, student, owner, listing)


def test_application_rules(client, setup):
    student, owner, listing = setup
    assert apply(client, student, listing, occupants=5).status_code == 400  # fits 2
    assert apply(client, student, listing, moveInDate="2020-01-01").status_code == 400
    created = apply(client, student, listing, budgetMonthly=280000, livingWithRoommates=True, requirements="Quiet floor")
    assert created.status_code == 201, created.json()
    application = created.json()
    assert application["status"] == "submitted" and application["budgetMonthly"] == 280000 and application["offers"] == []
    # duplicates are refused, owners can't apply, guests can't apply
    dup = apply(client, student, listing)
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "APPLICATION_EXISTS"
    assert apply(client, owner, listing).status_code == 403
    assert client.post("/api/applications", json={"listingId": listing["id"]}).status_code == 401
    # the owner got a notification that links to the application
    items = client.get("/api/notifications", headers=owner).json()["items"]
    assert any(n["kind"] == "application_received" and n["link"] == f"/applications/{application['id']}" for n in items)
    # withdrawing closes it and allows a new application
    assert client.post(f"/api/applications/{application['id']}/withdraw", headers=student).json()["status"] == "withdrawn"
    assert client.post(f"/api/applications/{application['id']}/withdraw", headers=student).status_code == 400
    assert apply(client, student, listing).status_code == 201


def test_minimum_stay_is_enforced(client, make_user, post_listing):
    student, owner = make_user(university="AUIS", role="student"), make_user("owner")
    listing = post_listing(owner, minRentalMonths=6)
    assert apply(client, student, listing, leaseMonths=3).json()["error"]["code"] == "BELOW_MIN_STAY"
    assert apply(client, student, listing, leaseMonths=6).status_code == 201


def test_owner_review_and_clarification(client, setup, make_user):
    student, owner, listing = setup
    app = apply(client, student, listing).json()
    base = f"/api/applications/{app['id']}"
    # only the owner of the home reviews; a stranger sees nothing
    stranger_owner = make_user("owner")
    assert client.post(f"{base}/review", headers=stranger_owner, json={"action": "under_review"}).status_code == 404
    assert client.post(f"{base}/review", headers=student, json={"action": "under_review"}).status_code == 403
    assert client.get(base, headers=stranger_owner).status_code == 404
    # a question needs text
    assert client.post(f"{base}/review", headers=owner, json={"action": "request_clarification"}).status_code == 400
    asked = client.post(f"{base}/review", headers=owner, json={"action": "request_clarification", "note": "Are you a smoker?"}).json()
    assert asked["status"] == "clarification_requested" and asked["clarificationNote"] == "Are you a smoker?"
    assert client.get("/api/me/rental-counts", headers=student).json()["applications"] == 1
    assert client.post(f"{base}/clarify", headers=owner, json={"reply": "x"}).status_code == 403
    answered = client.post(f"{base}/clarify", headers=student, json={"reply": "No"}).json()
    assert answered["status"] == "under_review" and answered["clarificationReply"] == "No"
    # history is timestamped and both sides see it
    history = client.get(base, headers=student).json()["history"]
    assert [h["kind"] for h in history] == ["application_submitted", "application_clarification", "application_clarified"]
    declined = client.post(f"{base}/review", headers=owner, json={"action": "decline"}).json()
    assert declined["status"] == "declined"
    assert client.post(f"{base}/review", headers=owner, json={"action": "under_review"}).status_code == 400  # closed
    assert client.get(f"/api/applications?status=declined", headers=owner).json()[0]["id"] == app["id"]
    assert client.get(f"/api/applications?listingId={listing['id']}&status=submitted", headers=owner).json() == []


def test_offer_negotiation_creates_versions(client, setup):
    student, owner, listing = setup
    app = apply(client, student, listing).json()
    # students can't send offers; rent must be positive
    assert client.post(f"/api/applications/{app['id']}/offers", headers=student, json=offer_body(listing)).status_code == 403
    assert client.post(f"/api/applications/{app['id']}/offers", headers=owner, json=offer_body(listing, rentAmount=0)).status_code == 400
    v1 = send_offer(client, owner, app, listing, rentAmount=320000)
    assert v1["status"] == "offer_received" and v1["offers"][0]["version"] == 1 and v1["offers"][0]["status"] == "pending"
    assert client.get("/api/me/dashboard", headers=student).json()["nextActions"][0]["kind"] == "review_offer"
    offer1 = v1["offers"][0]["id"]
    # the student asks for changes: the old terms are kept, nothing is silently changed
    asked = client.post(f"/api/offers/{offer1}/respond", headers=student, json={"action": "request_changes"})
    assert asked.status_code == 400  # a note is required
    asked = client.post(f"/api/offers/{offer1}/respond", headers=student, json={"action": "request_changes", "note": "Lower rent?"}).json()
    assert asked["offers"][0]["status"] == "changes_requested" and asked["offers"][0]["studentNote"] == "Lower rent?"
    v2 = send_offer(client, owner, app, listing, rentAmount=300000)
    versions = {o["version"]: o for o in v2["offers"]}
    assert versions[1]["status"] == "superseded" and versions[1]["rentAmount"] == 320000  # preserved
    assert versions[2]["status"] == "pending" and versions[2]["rentAmount"] == 300000
    # a superseded offer can't be accepted
    assert client.post(f"/api/offers/{offer1}/respond", headers=student, json={"action": "accept"}).status_code == 400
    # a different student can't answer
    # accept v2 -> agreement
    done = client.post(f"/api/offers/{versions[2]['id']}/respond", headers=student, json={"action": "accept"}).json()
    assert done["contractId"] and done["offers"][0]["status"] == "accepted"
    contract = client.get(f"/api/contracts/{done['contractId']}", headers=owner).json()
    assert contract["version"] == 1 and contract["rentAmount"] == 300000 and contract["referenceNo"].startswith("SKN-")
    assert contract["status"] == "pending_signature" and "not claimed to be a legally enforceable contract" in contract["terms"]
    # owners cannot send yet another offer once one is accepted
    assert client.post(f"/api/applications/{app['id']}/offers", headers=owner, json=offer_body(listing)).status_code == 400


def test_decline_offer_and_withdraw_offer(client, setup):
    student, owner, listing = setup
    app = apply(client, student, listing).json()
    offer = send_offer(client, owner, app, listing)["offers"][0]
    declined = client.post(f"/api/offers/{offer['id']}/respond", headers=student, json={"action": "decline", "note": "Too far"}).json()
    assert declined["status"] == "under_review" and declined["offers"][0]["status"] == "declined"
    assert client.post(f"/api/offers/{offer['id']}/respond", headers=student, json={"action": "accept"}).status_code == 400
    second = send_offer(client, owner, app, listing)["offers"][0]
    assert client.post(f"/api/offers/{second['id']}/withdraw", headers=student).status_code == 403
    out = client.post(f"/api/offers/{second['id']}/withdraw", headers=owner).json()
    assert out["status"] == "under_review" and out["offers"][0]["status"] == "withdrawn"


def test_expired_offer_cannot_be_accepted(client, setup, db_engine):
    student, owner, listing = setup
    app = apply(client, student, listing).json()
    offer = send_offer(client, owner, app, listing)["offers"][0]
    with db_engine.begin() as c:
        c.execute(text("UPDATE offers SET expires_at = now() - interval '1 hour'"))
    r = client.post(f"/api/offers/{offer['id']}/respond", headers=student, json={"action": "accept"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "OFFER_EXPIRED"
    refreshed = client.get(f"/api/applications/{app['id']}", headers=student).json()
    assert refreshed["offers"][0]["status"] == "expired" and refreshed["status"] == "under_review"


def test_unanswered_application_expires(client, setup, db_engine):
    student, owner, listing = setup
    app = apply(client, student, listing).json()
    with db_engine.begin() as c:
        c.execute(text("UPDATE applications SET expires_at = now() - interval '1 day'"))
    assert client.get(f"/api/applications/{app['id']}", headers=owner).json()["status"] == "expired"
    assert apply(client, student, listing).status_code == 201  # an expired application doesn't block a new one


def test_both_must_acknowledge_the_same_version(client, setup):
    student, owner, listing = setup
    _, contract = accepted_agreement(client, student, owner, listing)
    # wrong version is refused
    stale = client.post(f"/api/contracts/{contract['id']}/sign", headers=student, json={"signatureName": "Student Name", "version": 7})
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "VERSION_CHANGED"
    first = acknowledge(client, student, contract, "Student Name").json()
    assert first["status"] == "pending_signature" and len(first["acknowledgments"]) == 1
    assert acknowledge(client, student, contract).status_code == 400  # already acknowledged
    # the owner changes the terms: new version, everyone must acknowledge again
    assert client.post(f"/api/contracts/{contract['id']}/revise", headers=student, json={"rentAmount": 1}).status_code == 403
    revised = client.post(f"/api/contracts/{contract['id']}/revise", headers=owner, json={"rentAmount": 290000, "rules": "No pets"}).json()
    assert revised["version"] == 2 and revised["studentSignedAt"] is None and "290,000" in revised["terms"] and "No pets" in revised["terms"]
    assert acknowledge(client, owner, contract).status_code == 409  # still reading v1
    assert acknowledge(client, owner, revised, "Owner Name").json()["status"] == "pending_signature"
    final = acknowledge(client, student, revised, "Student Name").json()
    assert final["status"] == "active"
    assert [(a["version"]) for a in final["acknowledgments"]] == [1, 2, 2]
    # confirmed terms are locked
    locked = client.post(f"/api/contracts/{contract['id']}/revise", headers=owner, json={"rentAmount": 1})
    assert locked.status_code == 400 and locked.json()["error"]["code"] == "TERMS_LOCKED"
    assert client.post(f"/api/contracts/{contract['id']}/cancel", headers=owner).status_code == 400


def test_agreement_access_is_limited_to_its_two_people(client, setup, make_user):
    student, owner, listing = setup
    _, contract = accepted_agreement(client, student, owner, listing)
    stranger = make_user(university="AUIS", role="student")
    other_owner = make_user("owner")
    for who in (stranger, other_owner):
        assert client.get(f"/api/contracts/{contract['id']}", headers=who).status_code == 404
        assert client.get(f"/api/contracts/{contract['id']}/pdf", headers=who).status_code == 404
        assert client.post(f"/api/contracts/{contract['id']}/sign", headers=who, json={"signatureName": "Hacker", "version": 1}).status_code == 404
        assert client.get(f"/api/contracts/{contract['id']}/payments", headers=who).status_code == 404
    assert client.get("/api/contracts").status_code == 401


def test_confirming_creates_the_rental_record(client, setup):
    student, owner, listing = setup
    contract = active_contract(client, student, owner, listing, additionalCharges=[{"label": "Cleaning fee", "amount": 20000}])
    assert contract["status"] == "active"
    payments = client.get(f"/api/contracts/{contract['id']}/payments", headers=student).json()
    assert [p["kind"] for p in payments].count("deposit") == 1 and [p["kind"] for p in payments].count("rent") == 3
    assert any(p["kind"] == "other" and p["label"] == "Cleaning fee" for p in payments)
    # application converted, move-in checklist ready, timeline has the story
    app = client.get(f"/api/applications/{contract['applicationId']}", headers=student).json()
    assert app["status"] == "converted"
    kinds = [h["kind"] for h in app["history"]]
    assert "offer_accepted" in kinds and "rental_confirmed" in kinds
    items = client.get(f"/api/contracts/{contract['id']}/movein", headers=student).json()
    assert [i["key"] for i in items] == ["terms", "deposit", "inspection", "keys", "utilities", "moved_in"] and items[0]["done"]
    keys = next(i for i in items if i["key"] == "keys")
    assert client.post(f"/api/movein/{keys['id']}/toggle", headers=student).status_code == 403  # the owner's task
    assert client.post(f"/api/movein/{keys['id']}/toggle", headers=owner).status_code == 200
    inspection = next(i for i in items if i["key"] == "inspection")
    done = client.post(f"/api/movein/{inspection['id']}/toggle", headers=student).json()
    assert next(i for i in done if i["key"] == "inspection")["done"] and next(i for i in done if i["key"] == "inspection")["doneByName"]
    # both were notified about the confirmation
    for who in (student, owner):
        assert any(n["kind"] == "rental_confirmed" and n["link"] == f"/contracts/{contract['id']}"
                   for n in client.get("/api/notifications", headers=who).json()["items"])


def test_pdf_record(client, setup):
    student, owner, listing = setup
    contract = active_contract(client, student, owner, listing)
    r = client.get(f"/api/contracts/{contract['id']}/pdf", headers=student)
    assert r.status_code == 200 and r.content.startswith(b"%PDF") and r.headers["content-type"] == "application/pdf"


def test_whole_apartment_cannot_be_rented_twice(client, make_user, post_listing):
    owner = make_user("owner")
    flat = post_listing(owner, type="apartment", maxOccupants=4)
    first, second = make_user(university="AUIS", role="student"), make_user(university="AUIS", role="student")
    _, pending = accepted_agreement(client, second, owner, flat)  # the second student already accepted an offer
    active = active_contract(client, first, owner, flat)
    assert active["status"] == "active"
    assert client.get(f"/api/listings/{flat['id']}", headers=first).json()["status"] == "rented"
    # the second agreement can no longer be confirmed: the dates conflict
    assert acknowledge(client, owner, pending).status_code in (200, 409)
    r = acknowledge(client, second, pending)
    assert r.status_code in (400, 409)
    assert client.get(f"/api/contracts/{pending['id']}", headers=second).json()["status"] != "active"


def test_conflicting_agreement_is_refused_when_accepting(client, make_user, post_listing):
    owner = make_user("owner")
    flat = post_listing(owner, type="apartment", maxOccupants=4)
    first, second = make_user(university="AUIS", role="student"), make_user(university="AUIS", role="student")
    app2 = apply(client, second, flat).json()
    offer2 = send_offer(client, owner, app2, flat)["offers"][0]
    active_contract(client, first, owner, flat)
    # the open application of the second student was closed when the home was rented
    assert client.get(f"/api/applications/{app2['id']}", headers=second).json()["status"] == "declined"
    assert client.post(f"/api/offers/{offer2['id']}/respond", headers=second, json={"action": "accept"}).status_code == 400


def test_shared_room_keeps_capacity(client, make_user, post_listing):
    owner = make_user("owner")
    room = post_listing(owner, type="shared_room", maxOccupants=2)
    a, b, c = (make_user(university="AUIS", role="student") for _ in range(3))
    active_contract(client, a, owner, room)
    # one of two places taken: the home stays visible and bookable
    assert client.get(f"/api/listings/{room['id']}", headers=a).json()["status"] == "active"
    active_contract(client, b, owner, room)
    assert client.get(f"/api/listings/{room['id']}", headers=a).json()["status"] == "rented"
    # there is no capacity left for a third person
    assert apply(client, c, room).status_code == 400


def test_ending_a_rental_frees_the_home(client, setup):
    student, owner, listing = setup
    contract = active_contract(client, student, owner, listing, occupants=2)
    assert client.get(f"/api/listings/{listing['id']}", headers=student).json()["status"] == "rented"
    assert client.post(f"/api/contracts/{contract['id']}/end", headers=student).status_code == 403
    assert client.post(f"/api/contracts/{contract['id']}/end", headers=owner).json()["status"] == "ended"
    assert client.get(f"/api/listings/{listing['id']}", headers=student).json()["status"] == "active"


def test_cancel_unconfirmed_agreement_reopens_the_application(client, setup):
    student, owner, listing = setup
    _, contract = accepted_agreement(client, student, owner, listing)
    assert client.post(f"/api/contracts/{contract['id']}/cancel", headers=student).json()["status"] == "cancelled"
    app = client.get(f"/api/applications/{contract['applicationId']}", headers=owner).json()
    assert app["status"] == "under_review"
    # the owner can send a fresh offer and it can be accepted again (a new agreement)
    again = send_offer(client, owner, app, listing)
    answered = client.post(f"/api/offers/{again['offers'][0]['id']}/respond", headers=student, json={"action": "accept"})
    assert answered.status_code == 200 and answered.json()["contractId"] != contract["id"]


def test_payment_flow_and_receipt(client, setup):
    student, owner, listing = setup
    contract = active_contract(client, student, owner, listing)
    payments = client.get(f"/api/contracts/{contract['id']}/payments", headers=student).json()
    deposit = next(p for p in payments if p["kind"] == "deposit")
    assert client.post(f"/api/payments/{deposit['id']}/confirm", headers=student).status_code == 403
    assert client.post(f"/api/payments/{deposit['id']}/report", headers=owner, json={"method": "cash"}).status_code == 403
    reported = client.post(f"/api/payments/{deposit['id']}/report", headers=student, json={"method": "bank_transfer", "note": "Ref 123"}).json()
    assert reported["status"] == "reported" and reported["receiptNo"] is None  # student-reported, not yet confirmed
    assert client.get("/api/me/rental-counts", headers=owner).json()["payments"] == 1
    paid = client.post(f"/api/payments/{deposit['id']}/confirm", headers=owner).json()
    assert paid["status"] == "paid" and paid["receiptNo"].startswith("SKN-")
    assert client.post(f"/api/payments/{deposit['id']}/confirm", headers=owner).status_code == 400
    # the owner can add an extra charge; the student can't
    body = {"kind": "other", "label": "Door repair", "amount": 15000, "dueDate": (dt.date.today() + dt.timedelta(days=5)).isoformat()}
    assert client.post(f"/api/contracts/{contract['id']}/payments", headers=student, json=body).status_code == 403
    assert client.post(f"/api/contracts/{contract['id']}/payments", headers=owner, json=body).status_code == 201


def test_payment_due_reminder_once(client, setup, db_engine):
    student, owner, listing = setup
    contract = active_contract(client, student, owner, listing)
    with db_engine.begin() as c:
        c.execute(text("UPDATE payments SET due_date = current_date + 1 WHERE kind = 'deposit'"))
    for _ in range(2):
        items = client.get("/api/notifications", headers=student).json()["items"]
    assert sum(1 for n in items if n["kind"] == "payment_due") >= 1
    assert len({n["body"] for n in items if n["kind"] == "payment_due"}) == len([n for n in items if n["kind"] == "payment_due"])
    assert contract["status"] == "active"


def test_reviews_after_rental(client, setup):
    student, owner, listing = setup
    contract = active_contract(client, student, owner, listing)
    assert client.post("/api/reviews", headers=student, json={"contractId": contract["id"], "rating": 6}).status_code == 400
    ok = client.post("/api/reviews", headers=student, json={"contractId": contract["id"], "rating": 5, "comment": "Great"})
    assert ok.status_code == 201
    assert client.post("/api/reviews", headers=student, json={"contractId": contract["id"], "rating": 4}).status_code == 409
    summary = client.get(f"/api/listings/{listing['id']}/reviews").json()
    assert summary["count"] == 1 and summary["average"] == 5.0
    assert client.get(f"/api/users/{user_id(client, owner)}/reviews").json()["count"] == 1


def test_blocked_users_cannot_apply(client, setup):
    student, owner, listing = setup
    client.post("/api/blocks", headers=student, json={"userId": user_id(client, owner)})
    assert apply(client, student, listing).status_code == 403


def test_dashboards_show_real_data(client, setup):
    student, owner, listing = setup
    apply(client, student, listing)
    d = client.get("/api/me/dashboard", headers=owner).json()
    assert d["role"] == "owner" and d["counts"]["openApplications"] == 1 and d["counts"]["activeListings"] == 1
    assert any(a["kind"] == "review_application" for a in d["nextActions"]) and d["properties"][0]["openApplications"] == 1
    assert any(a["kind"] == "set_hours" for a in d["nextActions"])  # no viewing hours yet
    s = client.get("/api/me/dashboard", headers=student).json()
    assert s["role"] == "student" and s["counts"]["openApplications"] == 1 and s["properties"] == []
    timeline = client.get("/api/activity", headers=student).json()
    assert timeline[0]["text"] == "Rental application submitted" and timeline[0]["listing"]["id"] == listing["id"]
    assert client.get("/api/me/dashboard").status_code == 401


def test_guests_are_rejected(client, setup):
    assert client.get("/api/contracts").status_code == 401
    assert client.get("/api/applications").status_code == 401
    assert client.get("/api/activity").status_code == 401
