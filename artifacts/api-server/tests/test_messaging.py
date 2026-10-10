import pytest
from sqlalchemy import text

from .conftest import user_id


@pytest.fixture
def pair(client, make_user, post_listing):
    """A student and an owner with a listing; the student opens a chat about it."""
    student, owner = make_user(university="AUIS"), make_user("owner")
    listing = post_listing(owner)
    conversation = client.post(
        "/api/conversations", headers=student, json={"userId": user_id(client, owner), "listingId": listing["id"]}
    ).json()
    return student, owner, listing, conversation


def send(client, headers, conversation_id, body, **extra):
    response = client.post(f"/api/conversations/{conversation_id}/messages", headers=headers, json={"body": body, **extra})
    assert response.status_code == 201, response.json()
    return response.json()


def test_start_conversation_is_reused(client, pair):
    student, owner, listing, conversation = pair
    assert conversation["otherUser"]["role"] == "owner"
    assert conversation["listing"]["id"] == listing["id"]
    assert conversation["canMessage"] is True and conversation["unreadCount"] == 0
    again = client.post("/api/conversations", headers=owner, json={"userId": user_id(client, student)}).json()
    assert again["id"] == conversation["id"]  # one conversation per pair

    response = client.post("/api/conversations", headers=student, json={"userId": user_id(client, student)})
    assert response.status_code == 400


def test_send_read_and_unread_counts(client, pair):
    student, owner, listing, conversation = pair
    cid = conversation["id"]
    first = send(client, student, cid, "  Hello, is this room still available?  ", sharedListingId=listing["id"])
    assert first["body"] == "Hello, is this room still available?" and first["isMine"] is True
    assert first["sharedListing"]["title"] == listing["title"]

    assert client.get("/api/me/unread-count", headers=owner).json() == {"count": 1}
    assert client.get("/api/me/unread-count", headers=student).json() == {"count": 0}
    inbox = client.get("/api/conversations", headers=owner).json()
    assert inbox[0]["unreadCount"] == 1 and inbox[0]["lastMessage"]["body"].startswith("Hello")
    assert inbox[0]["lastMessage"]["isMine"] is False

    assert client.post(f"/api/conversations/{cid}/read", headers=owner).status_code == 204
    assert client.get("/api/me/unread-count", headers=owner).json() == {"count": 0}


def test_message_paging(client, pair):
    student, owner, _, conversation = pair
    cid = conversation["id"]
    for n in range(3):
        send(client, student if n % 2 == 0 else owner, cid, f"message {n}")
    first = client.get(f"/api/conversations/{cid}/messages", headers=owner, params={"limit": 2}).json()
    assert [m["body"] for m in first["items"]] == ["message 2", "message 1"] and first["hasMore"] is True
    older = client.get(
        f"/api/conversations/{cid}/messages", headers=owner, params={"limit": 2, "before": first["items"][-1]["createdAt"]}
    ).json()
    assert [m["body"] for m in older["items"]] == ["message 0"] and older["hasMore"] is False


def test_outsiders_cannot_read_or_write(client, pair, make_user):
    _, _, _, conversation = pair
    stranger = make_user("owner")
    assert client.get(f"/api/conversations/{conversation['id']}/messages", headers=stranger).status_code == 404
    response = client.post(f"/api/conversations/{conversation['id']}/messages", headers=stranger, json={"body": "hi"})
    assert response.status_code == 404


def test_empty_message_rejected(client, pair):
    student, _, _, conversation = pair
    response = client.post(f"/api/conversations/{conversation['id']}/messages", headers=student, json={"body": "   "})
    assert response.status_code == 400


def test_blocking(client, pair):
    student, owner, _, conversation = pair
    cid, owner_id = conversation["id"], user_id(client, owner)
    assert client.post("/api/blocks", headers=student, json={"userId": owner_id}).status_code == 204
    assert client.post("/api/blocks", headers=student, json={"userId": owner_id}).status_code == 204  # idempotent
    assert [b["user"]["id"] for b in client.get("/api/blocks", headers=student).json()] == [owner_id]

    for sender in (student, owner):  # neither side can message
        response = client.post(f"/api/conversations/{cid}/messages", headers=sender, json={"body": "hello"})
        assert response.status_code == 403 and response.json()["error"]["code"] == "BLOCKED"
    mine = client.get(f"/api/conversations/{cid}", headers=student).json()
    assert mine["blockedByMe"] is True and mine["canMessage"] is False
    assert client.get(f"/api/conversations/{cid}", headers=owner).json()["blockedByMe"] is False

    assert client.delete(f"/api/blocks/{owner_id}", headers=student).status_code == 204
    send(client, owner, cid, "Back in touch")


def test_banned_user_cannot_be_messaged(client, pair, db_engine):
    student, owner, _, conversation = pair
    with db_engine.begin() as connection:
        connection.execute(text("UPDATE users SET is_banned = true WHERE id = :id"), {"id": user_id(client, owner)})
    response = client.post(f"/api/conversations/{conversation['id']}/messages", headers=student, json={"body": "hi"})
    assert response.status_code == 403
