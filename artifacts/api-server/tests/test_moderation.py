from sqlalchemy import text

from .conftest import user_id


def report(client, headers, target_type, target_id, reason="fake_scam", **extra):
    return client.post(
        "/api/reports", headers=headers, json={"targetType": target_type, "targetId": target_id, "reason": reason, **extra}
    )


def test_report_listing(client, make_user, post_listing):
    owner, student = make_user("owner"), make_user(university="UoS")
    listing = post_listing(owner)
    first = report(client, student, "listing", listing["id"], details="Asked for a deposit before viewing")
    assert first.status_code == 201
    assert first.json()["status"] == "open" and first.json()["details"].startswith("Asked")
    again = report(client, student, "listing", listing["id"])
    assert again.json()["id"] == first.json()["id"]  # no duplicates

    assert report(client, owner, "listing", listing["id"]).status_code == 400  # own listing
    assert report(client, student, "user", "00000000-0000-0000-0000-000000000000").status_code == 404


def test_report_message_only_by_participants(client, make_user):
    a, b, outsider = make_user(university="UoS"), make_user("owner"), make_user("owner")
    conversation = client.post("/api/conversations", headers=a, json={"userId": user_id(client, b)}).json()
    message = client.post(f"/api/conversations/{conversation['id']}/messages", headers=b, json={"body": "rude"}).json()
    assert report(client, outsider, "message", message["id"], "harassment").status_code == 404
    assert report(client, a, "message", message["id"], "harassment").status_code == 201


def test_admin_only(client, make_user):
    student = make_user(university="UoS")
    for path in ("/api/admin/reports", "/api/admin/feedback", "/api/admin/stats"):
        response = client.get(path, headers=student)
        assert response.status_code == 403 and response.json()["error"]["code"] == "ADMIN_ONLY"


def test_remove_reported_listing(client, make_user, make_admin, post_listing, db_engine):
    owner, a, b, admin = make_user("owner"), make_user(university="UoS"), make_user(university="AUIS"), make_admin()
    listing = post_listing(owner, title="Too good to be true flat")
    first = report(client, a, "listing", listing["id"]).json()
    report(client, b, "listing", listing["id"], "wrong_price_info")

    queue = client.get("/api/admin/reports", headers=admin).json()
    assert len(queue) == 2
    assert queue[0]["targetLabel"].startswith("Too good to be true flat")
    assert queue[0]["targetOwnerId"] == user_id(client, owner)

    resolved = client.post(f"/api/admin/reports/{first['id']}/resolve", headers=admin,
                           json={"action": "remove_listing", "note": "Scam pattern"})
    assert resolved.status_code == 200 and resolved.json()["status"] == "resolved"
    assert client.get("/api/admin/reports", headers=admin).json() == []  # both closed together
    assert client.get(f"/api/listings/{listing['id']}", headers=a).status_code == 404
    with db_engine.connect() as connection:
        actions = connection.execute(text("SELECT action, note FROM admin_actions")).all()
    assert actions == [("remove_listing", "Scam pattern")]

    again = client.post(f"/api/admin/reports/{first['id']}/resolve", headers=admin, json={"action": "dismiss"})
    assert again.status_code == 409


def test_ban_from_message_report_and_wrong_action(client, make_user, make_admin):
    a, b, admin = make_user(university="UoS"), make_user("owner"), make_admin()
    conversation = client.post("/api/conversations", headers=a, json={"userId": user_id(client, b)}).json()
    message = client.post(f"/api/conversations/{conversation['id']}/messages", headers=b, json={"body": "spam spam"}).json()
    reported = report(client, a, "message", message["id"], "harassment").json()

    wrong = client.post(f"/api/admin/reports/{reported['id']}/resolve", headers=admin, json={"action": "remove_listing"})
    assert wrong.status_code == 400 and wrong.json()["error"]["code"] == "INVALID_ACTION"

    banned = client.post(f"/api/admin/reports/{reported['id']}/resolve", headers=admin, json={"action": "ban_user"})
    assert banned.status_code == 200
    assert client.get("/api/me", headers=b).status_code == 403  # the sender is banned


def test_dismiss_and_manual_ban(client, make_user, make_admin):
    target, student, admin = make_user("owner"), make_user(university="UoS"), make_admin()
    reported = report(client, student, "user", user_id(client, target), "other").json()
    dismissed = client.post(f"/api/admin/reports/{reported['id']}/resolve", headers=admin, json={"action": "dismiss"})
    assert dismissed.json()["status"] == "dismissed"
    assert len(client.get("/api/admin/reports", headers=admin, params={"status": "dismissed"}).json()) == 1

    target_id = user_id(client, target)
    assert client.post(f"/api/admin/users/{target_id}/ban", headers=admin, json={"banned": True}).status_code == 204
    assert client.get("/api/me", headers=target).status_code == 403
    assert client.post(f"/api/admin/users/{target_id}/ban", headers=admin, json={"banned": False}).status_code == 204
    assert client.get("/api/me", headers=target).status_code == 200
    other_admin = make_admin()
    response = client.post(f"/api/admin/users/{user_id(client, other_admin)}/ban", headers=admin, json={"banned": True})
    assert response.status_code == 400


def test_feedback_and_stats(client, make_user, make_admin):
    student, admin = make_user(university="UoS"), make_admin()
    assert client.post("/api/feedback", headers=student, json={"rating": 4, "text": "Search is great"}).status_code == 201
    assert client.post("/api/feedback", headers=student, json={"rating": 6, "text": "Too high"}).status_code == 400
    feedback = client.get("/api/admin/feedback", headers=admin).json()
    assert feedback[0]["rating"] == 4 and feedback[0]["user"]["fullName"].startswith("Test")

    stats = client.get("/api/admin/stats", headers=admin).json()
    assert stats["students"] == 1 and stats["feedbackCount"] == 1 and stats["averageRating"] == 4.0
