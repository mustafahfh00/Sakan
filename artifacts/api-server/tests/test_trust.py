"""Verification badges, duplicate-photo guard and maintenance requests."""

import datetime as dt

import pytest

from .conftest import user_id
from .helpers import accepted_agreement, active_contract

signed_contract = active_contract


def upload(client, headers, extra=b"\x00", purpose="verification"):
    response = client.post(f"/api/documents?purpose={purpose}", headers=headers, files={"file": ("a.png", b"\x89PNG\r\n\x1a\n" + extra * 32)})
    assert response.status_code == 201, response.json()
    return response.json()["url"]


def upload_public(client, headers, extra=b"\x00"):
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
    original = upload_public(client, honest, b"\x09")
    post_listing(honest, photos=[original])
    copy = upload_public(client, thief, b"\x09")  # identical bytes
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

    photo = upload(client, student, b"\x05", purpose="maintenance")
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
    assert any(n["kind"] == "maintenance_updated" and "ixed" in n["title"] for n in client.get("/api/notifications", headers=student).json()["items"])


def test_maintenance_needs_active_tenant(client, people, make_user):
    student, owner, listing = people
    _, contract = accepted_agreement(client, student, owner, listing)
    body = {"contractId": contract["id"], "title": "Broken AC"}
    assert client.post("/api/maintenance", headers=student, json=body).status_code == 400  # not signed yet
    assert client.post("/api/maintenance", headers=owner, json=body).status_code == 404  # owners can't file them


def test_private_documents_are_not_public(client, people, make_user, make_admin):
    student, owner, listing = people
    doc = upload(client, student, b"\x11")
    assert client.get(doc).status_code == 401  # no token, no document
    assert client.get(doc, headers=student).status_code == 200
    assert client.get(doc, headers=owner).status_code == 404  # another user
    assert client.get(doc, headers=make_user("owner")).status_code == 404
    assert client.get(doc, headers=make_admin()).status_code == 200  # admins review verification documents
    # a verification document must be a private document, not a public listing photo
    public = client.post("/api/photos", headers=student, files={"file": ("a.png", b"\x89PNG\r\n\x1a\n" + b"\x12" * 32)}).json()["url"]
    assert client.post("/api/verifications", headers=student, json={"documentUrl": public}).status_code == 400
    # maintenance photos are readable by the home's owner only after a request references them
    contract = signed_contract(client, student, owner, listing)
    photo = upload(client, student, b"\x13", purpose="maintenance")
    assert client.get(photo, headers=owner).status_code == 404
    client.post("/api/maintenance", headers=student, json={"contractId": contract["id"], "title": "Leak", "photoUrl": photo})
    assert client.get(photo, headers=owner).status_code == 200
    # wrong purpose is refused when used for verification
    assert client.post("/api/verifications", headers=student, json={"documentUrl": photo}).status_code == 400
