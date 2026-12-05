"""Verification badges, duplicate-photo guard and maintenance requests."""

import datetime as dt

import pytest

from .conftest import user_id
from .test_rental import apply, signed_contract


def upload(client, headers, extra=b"\x00"):
    response = client.post("/api/photos", headers=headers, files={"file": ("a.png", b"\x89PNG\r\n\x1a\n" + extra * 32)})
    assert response.status_code == 201, response.json()
    return response.json()["url"]


@pytest.fixture
def people(client, make_user, post_listing):
    student, owner = make_user(role="student", university="AUIS"), make_user("owner")
    return student, owner, post_listing(owner, deposit=100000)


def test_verification_flow(client, make_user, make_admin):
    owner, admin = make_user("owner"), make_admin()
    oid = user_id(client, owner)
    assert client.get(f"/api/users/{oid}/trust").json()["verified"] is False
    assert client.get("/api/me/verification", headers=owner).json() == {"verified": False, "request": None}

    # a document that is not mine is refused
    stranger_photo = upload(client, admin, b"\x01")
    assert client.post("/api/verifications", headers=owner, json={"documentUrl": stranger_photo}).status_code == 400

    document = upload(client, owner, b"\x02")
    request = client.post("/api/verifications", headers=owner, json={"documentUrl": document, "note": "My ID"})
    assert request.status_code == 201 and request.json()["status"] == "pending"
    assert client.post("/api/verifications", headers=owner, json={"documentUrl": document}).status_code == 409

    assert client.get("/api/admin/verifications", headers=owner).status_code == 403
    queue = client.get("/api/admin/verifications", headers=admin).json()
    assert [q["user"]["id"] for q in queue] == [oid]
    decided = client.post(f"/api/admin/verifications/{request.json()['id']}/decide", headers=admin, json={"action": "approve"})
    assert decided.json()["status"] == "approved"
    assert client.post(f"/api/admin/verifications/{request.json()['id']}/decide", headers=admin, json={"action": "reject"}).status_code == 400

    assert client.get("/api/me/verification", headers=owner).json()["verified"] is True
    trust = client.get(f"/api/users/{oid}/trust").json()  # public
    assert trust["verified"] is True and trust["rentalsCompleted"] == 0 and trust["reviewAverage"] is None
    assert client.post("/api/verifications", headers=owner, json={"documentUrl": document}).status_code == 409


def test_rejected_can_try_again(client, make_user, make_admin):
    student, admin = make_user(role="student", university="AUIS"), make_admin()
    first = client.post("/api/verifications", headers=student, json={"documentUrl": upload(client, student, b"\x03")}).json()
    client.post(f"/api/admin/verifications/{first['id']}/decide", headers=admin, json={"action": "reject", "note": "Blurry"})
    status = client.get("/api/me/verification", headers=student).json()
    assert status["verified"] is False and status["request"]["adminNote"] == "Blurry"
    assert client.post("/api/verifications", headers=student, json={"documentUrl": upload(client, student, b"\x04")}).status_code == 201


def test_copied_photo_is_blocked(client, make_user, post_listing):
    honest, thief = make_user("owner"), make_user("owner")
    original = upload(client, honest, b"\x09")
    post_listing(honest, photos=[original])
    copy = upload(client, thief, b"\x09")  # identical bytes
    response = client.post("/api/listings", headers=thief, json={
        "type": "private_room", "title": "Copied room", "description": "Quiet furnished room near everything.",
        "rentAmount": 100000, "bedrooms": 1, "bathrooms": 1, "furnished": "yes", "maxOccupants": 1,
        "neighborhoodId": 1, "addressText": "Goizha", "availableFrom": "2026-12-01", "photos": [copy],
    })
    assert response.status_code == 400 and response.json()["error"]["code"] == "DUPLICATE_PHOTO"
    # the same person reusing their own photo is fine
    post_listing(honest, photos=[original])


def test_maintenance_flow(client, people):
    student, owner, listing = people
    # no contract yet
    contract = signed_contract(client, student, owner, listing)
    assert contract["status"] == "active"

    photo = upload(client, student, b"\x05")
    created = client.post("/api/maintenance", headers=student, json={
        "contractId": contract["id"], "category": "plumbing", "title": "Leaking tap", "description": "Kitchen", "photoUrl": photo,
    })
    assert created.status_code == 201, created.json()
    request = created.json()
    assert request["status"] == "open" and request["category"] == "plumbing"
    assert client.get("/api/me/rental-counts", headers=owner).json()["maintenance"] == 1

    assert client.post(f"/api/maintenance/{request['id']}/status", headers=student, json={"status": "fixed"}).status_code == 403
    progress = client.post(f"/api/maintenance/{request['id']}/status", headers=owner, json={"status": "in_progress", "note": "Plumber Friday"})
    assert progress.json()["status"] == "in_progress" and progress.json()["ownerNote"] == "Plumber Friday"
    assert client.post(f"/api/maintenance/{request['id']}/status", headers=owner, json={"status": "fixed"}).json()["status"] == "fixed"
    assert client.post(f"/api/maintenance/{request['id']}/status", headers=owner, json={"status": "seen"}).status_code == 400
    assert client.get("/api/me/rental-counts", headers=owner).json()["maintenance"] == 0
    assert len(client.get("/api/maintenance", headers=owner).json()) == 1
    chat = client.get("/api/conversations", headers=student).json()[0]
    assert "fixed" in chat["lastMessage"]["body"]


def test_maintenance_needs_active_tenant(client, people, make_user):
    student, owner, listing = people
    application = apply(client, student, listing).json()
    client.post(f"/api/applications/{application['id']}/decision", headers=owner, json={"action": "accept"})
    contract = client.post("/api/contracts", headers=owner, json={"applicationId": application["id"]}).json()
    body = {"contractId": contract["id"], "title": "Broken AC"}
    assert client.post("/api/maintenance", headers=student, json=body).status_code == 400  # not signed yet
    assert client.post("/api/maintenance", headers=owner, json=body).status_code == 404  # owners can't file them
