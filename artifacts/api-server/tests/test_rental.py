"""The whole rental journey: viewing -> application -> contract -> payments -> review."""

import datetime as dt

import pytest

from .conftest import user_id


def in_days(days: int) -> str:
    return (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=days)).isoformat()


@pytest.fixture
def setup(client, make_user, post_listing):
    student, owner = make_user(university="AUIS", role="student"), make_user("owner")
    listing = post_listing(owner, deposit=300000, maxOccupants=2)
    return student, owner, listing


def apply(client, student, listing, **extra):
    payload = {"listingId": listing["id"], "moveInDate": (dt.date.today() + dt.timedelta(days=10)).isoformat(),
               "leaseMonths": 3, "occupants": 1, "message": "Quiet student", **extra}
    return client.post("/api/applications", headers=student, json=payload)


def signed_contract(client, student, owner, listing):
    application = apply(client, student, listing).json()
    client.post(f"/api/applications/{application['id']}/decision", headers=owner, json={"action": "accept"})
    contract = client.post("/api/contracts", headers=owner, json={"applicationId": application["id"]}).json()
    client.post(f"/api/contracts/{contract['id']}/sign", headers=owner, json={"signatureName": "Owner Name"})
    return client.post(f"/api/contracts/{contract['id']}/sign", headers=student, json={"signatureName": "Student Name"}).json()


def test_viewing_flow(client, setup):
    student, owner, listing = setup
    created = client.post("/api/viewings", headers=student,
                          json={"listingId": listing["id"], "scheduledAt": in_days(2), "note": "After class"})
    assert created.status_code == 201, created.json()
    viewing = created.json()
    assert viewing["status"] == "pending" and viewing["mode"] == "in_person"

    # only one open request per home
    assert client.post("/api/viewings", headers=student, json={"listingId": listing["id"], "scheduledAt": in_days(3)}).status_code == 409
    # past times and owners are refused
    assert client.post("/api/viewings", headers=student, json={"listingId": listing["id"], "scheduledAt": in_days(-1)}).status_code in (400, 409)
    assert client.post("/api/viewings", headers=owner, json={"listingId": listing["id"], "scheduledAt": in_days(2)}).status_code == 403

    assert client.get("/api/me/rental-counts", headers=owner).json()["viewings"] == 1
    # the student cannot answer their own request
    assert client.post(f"/api/viewings/{viewing['id']}/respond", headers=student, json={"action": "confirm"}).status_code == 403
    done = client.post(f"/api/viewings/{viewing['id']}/respond", headers=owner,
                       json={"action": "reschedule", "scheduledAt": in_days(4), "note": "Ring the bell"}).json()
    assert done["status"] == "confirmed" and done["ownerNote"] == "Ring the bell"
    assert client.post(f"/api/viewings/{viewing['id']}/complete", headers=owner).json()["status"] == "completed"
    assert len(client.get("/api/viewings", headers=student).json()) == 1
    # the owner was told in the chat
    chat = client.get("/api/conversations", headers=owner).json()[0]
    assert "Viewing" in chat["lastMessage"]["body"] or "viewing" in chat["lastMessage"]["body"]


def test_cancel_viewing(client, setup):
    student, owner, listing = setup
    viewing = client.post("/api/viewings", headers=student, json={"listingId": listing["id"], "scheduledAt": in_days(2)}).json()
    assert client.post(f"/api/viewings/{viewing['id']}/cancel", headers=student).json()["status"] == "cancelled"
    assert client.post(f"/api/viewings/{viewing['id']}/cancel", headers=student).status_code == 400
    # now a new request is allowed
    assert client.post("/api/viewings", headers=student, json={"listingId": listing["id"], "scheduledAt": in_days(3)}).status_code == 201


def test_application_rules(client, setup, make_user):
    student, owner, listing = setup
    assert apply(client, student, listing, occupants=5).status_code == 400  # fits 2
    application = apply(client, student, listing)
    assert application.status_code == 201 and application.json()["status"] == "pending"
    assert apply(client, student, listing).status_code == 409
    assert client.post("/api/applications", headers=owner, json={"listingId": listing["id"], "moveInDate": "2030-01-01", "leaseMonths": 3}).status_code == 403

    other = make_user(role="student", university="AUIS")
    assert client.post(f"/api/applications/{application.json()['id']}/decision", headers=other, json={"action": "accept"}).status_code == 404
    assert client.post(f"/api/applications/{application.json()['id']}/decision", headers=student, json={"action": "accept"}).status_code == 403
    rejected = client.post(f"/api/applications/{application.json()['id']}/decision", headers=owner, json={"action": "reject"}).json()
    assert rejected["status"] == "rejected"
    assert apply(client, student, listing).status_code == 201  # may apply again after a rejection


def test_contract_needs_accepted_application(client, setup):
    student, owner, listing = setup
    application = apply(client, student, listing).json()
    assert client.post("/api/contracts", headers=owner, json={"applicationId": application["id"]}).status_code == 400
    client.post(f"/api/applications/{application['id']}/decision", headers=owner, json={"action": "accept"})
    contract = client.post("/api/contracts", headers=owner, json={"applicationId": application["id"], "extraTerms": "No smoking."})
    assert contract.status_code == 201, contract.json()
    body = contract.json()
    assert body["status"] == "pending_signature" and body["rentAmount"] == 300000 and body["depositAmount"] == 300000
    assert "No smoking." in body["terms"] and "RESIDENTIAL RENTAL AGREEMENT" in body["terms"]
    assert client.post("/api/contracts", headers=owner, json={"applicationId": application["id"]}).status_code == 400


def test_signing_activates_and_creates_payments(client, setup, make_user):
    student, owner, listing = setup
    rival = make_user(role="student", university="AUIS")
    rival_application = apply(client, rival, listing).json()
    contract = signed_contract(client, student, owner, listing)

    assert contract["status"] == "active" and contract["ownerSignature"] == "Owner Name"
    assert client.get(f"/api/listings/{listing['id']}", headers=owner).json()["status"] == "rented"
    apps = {a["id"]: a for a in client.get("/api/applications", headers=rival).json()}
    assert apps[rival_application["id"]]["status"] == "rejected"  # others are told it's gone

    payments = client.get(f"/api/contracts/{contract['id']}/payments", headers=student).json()
    assert [p["kind"] for p in payments] == ["deposit", "rent", "rent", "rent"]
    assert all(p["status"] == "due" for p in payments)
    # strangers see nothing
    assert client.get(f"/api/contracts/{contract['id']}", headers=rival).status_code == 404


def test_single_signature_stays_pending_and_can_cancel(client, setup):
    student, owner, listing = setup
    application = apply(client, student, listing).json()
    client.post(f"/api/applications/{application['id']}/decision", headers=owner, json={"action": "accept"})
    contract = client.post("/api/contracts", headers=owner, json={"applicationId": application["id"]}).json()
    signed = client.post(f"/api/contracts/{contract['id']}/sign", headers=student, json={"signatureName": "Student Name"}).json()
    assert signed["status"] == "pending_signature" and signed["studentSignedAt"] and signed["ownerSignedAt"] is None
    assert client.post(f"/api/contracts/{contract['id']}/sign", headers=student, json={"signatureName": "Again"}).status_code == 400
    assert client.get("/api/me/rental-counts", headers=owner).json()["contracts"] == 1
    assert client.post(f"/api/contracts/{contract['id']}/cancel", headers=owner).json()["status"] == "cancelled"
    assert client.get(f"/api/listings/{listing['id']}", headers=owner).json()["status"] == "active"


def test_payment_flow_and_receipt(client, setup):
    student, owner, listing = setup
    contract = signed_contract(client, student, owner, listing)
    deposit = client.get(f"/api/contracts/{contract['id']}/payments", headers=student).json()[0]

    assert client.post(f"/api/payments/{deposit['id']}/report", headers=owner, json={"method": "cash"}).status_code == 403
    reported = client.post(f"/api/payments/{deposit['id']}/report", headers=student, json={"method": "cash", "note": "Handed over"}).json()
    assert reported["status"] == "reported"
    assert client.get("/api/me/rental-counts", headers=owner).json()["payments"] == 1
    assert client.post(f"/api/payments/{deposit['id']}/confirm", headers=student).status_code == 403
    paid = client.post(f"/api/payments/{deposit['id']}/confirm", headers=owner).json()
    assert paid["status"] == "paid" and paid["receiptNo"].startswith("SKN-")
    assert client.post(f"/api/payments/{deposit['id']}/confirm", headers=owner).status_code == 400


def test_reviews_after_rental(client, setup):
    student, owner, listing = setup
    # no review before a signed contract
    application = apply(client, student, listing).json()
    client.post(f"/api/applications/{application['id']}/decision", headers=owner, json={"action": "accept"})
    pending = client.post("/api/contracts", headers=owner, json={"applicationId": application["id"]}).json()
    assert client.post("/api/reviews", headers=student, json={"contractId": pending["id"], "rating": 5}).status_code == 400
    client.post(f"/api/contracts/{pending['id']}/sign", headers=owner, json={"signatureName": "Owner Name"})
    client.post(f"/api/contracts/{pending['id']}/sign", headers=student, json={"signatureName": "Student Name"})

    review = client.post("/api/reviews", headers=student, json={"contractId": pending["id"], "rating": 4, "comment": "Clean and quiet"})
    assert review.status_code == 201 and review.json()["targetId"] == user_id(client, owner)
    assert client.post("/api/reviews", headers=student, json={"contractId": pending["id"], "rating": 5}).status_code == 409
    client.post("/api/reviews", headers=owner, json={"contractId": pending["id"], "rating": 5})
    assert client.post("/api/reviews", headers=student, json={"contractId": pending["id"], "rating": 9}).status_code == 400

    summary = client.get(f"/api/listings/{listing['id']}/reviews").json()  # public
    assert summary["count"] == 1 and summary["average"] == 4.0 and summary["items"][0]["comment"] == "Clean and quiet"
    assert client.get(f"/api/users/{user_id(client, owner)}/reviews").json()["count"] == 1
    assert client.get(f"/api/users/{user_id(client, student)}/reviews").json()["average"] == 5.0
    assert client.post(f"/api/contracts/{pending['id']}/end", headers=owner).json()["status"] == "ended"


def test_guests_are_rejected(client, setup):
    _, _, listing = setup
    assert client.post("/api/viewings", json={"listingId": listing["id"], "scheduledAt": in_days(2)}).status_code == 401
    assert client.get("/api/contracts").status_code == 401
