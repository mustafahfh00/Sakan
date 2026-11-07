"""Guest browsing: what people can see BEFORE they create an account, and what stays protected.

Guests may search listings, open a listing and see roommate COUNTS. Everything that changes
data, contacts someone or reveals a person stays behind sign-in — on the server, not just in the app.
"""

import pytest
from sqlalchemy import text

from .conftest import user_id


@pytest.fixture
def shared_listing(make_user, post_listing):
    """An owner who shares the exact pin with members, and one of their listings."""
    owner = make_user("owner")
    listing = post_listing(owner, lat=35.5871, lng=45.4452, showExactLocation=True)
    return owner, listing


def test_guest_can_search_and_filter(client, make_user, post_listing):
    owner = make_user("owner")
    post_listing(owner, title="Cheap room", rentAmount=200000)
    post_listing(owner, title="Big flat", type="apartment", rentAmount=700000, bedrooms=3, amenities=["AC", "parking"])

    page = client.get("/api/listings").json()
    assert page["total"] == 2
    assert client.get("/api/listings", params={"maxRent": 300000}).json()["total"] == 1
    assert client.get("/api/listings", params={"type": "apartment", "minBedrooms": 2}).json()["total"] == 1


def test_amenities_filter_needs_all_of_them(client, make_user, post_listing):
    owner = make_user("owner")
    post_listing(owner, title="AC only", amenities=["AC"])
    post_listing(owner, title="AC and parking", amenities=["AC", "parking"])

    titles = lambda params: {item["title"] for item in client.get("/api/listings", params=params).json()["items"]}  # noqa: E731
    assert titles({"amenities": ["AC"]}) == {"AC only", "AC and parking"}
    assert titles({"amenities": ["AC", "parking"]}) == {"AC and parking"}
    assert client.get("/api/listings", params={"amenities": ["jacuzzi"]}).status_code == 400


def test_guest_sees_listing_without_private_details(client, make_user, shared_listing):
    owner, listing = shared_listing
    guest_view = client.get(f"/api/listings/{listing['id']}")
    assert guest_view.status_code == 200
    body = guest_view.json()
    assert body["owner"]["phone"] is None  # contacting the owner needs an account
    assert body["owner"]["fullName"] == "Test"  # first name only ("Test Owner 1")
    assert body["location"]["approximate"] is True  # no exact pin for guests
    assert body["isMine"] is False

    # Guests also get approximate pins in search results.
    assert client.get("/api/listings").json()["items"][0]["location"]["approximate"] is True

    # A signed-in member still sees what the owner chose to share.
    student = make_user(university="AUIS")
    member_view = client.get(f"/api/listings/{listing['id']}", headers=student).json()
    assert member_view["location"]["approximate"] is False
    assert member_view["owner"]["fullName"] == "Test Owner 1"


def test_guest_views_are_not_counted(client, make_user, shared_listing):
    _, listing = shared_listing
    client.get(f"/api/listings/{listing['id']}")
    client.get(f"/api/listings/{listing['id']}")
    student = make_user(university="AUIS")
    assert client.get(f"/api/listings/{listing['id']}", headers=student).json()["viewCount"] == 1


def test_guest_cannot_see_hidden_or_removed_listings(client, make_user, post_listing):
    owner = make_user("owner")
    hidden = post_listing(owner)
    removed = post_listing(owner)
    client.patch(f"/api/listings/{hidden['id']}", headers=owner, json={"status": "hidden"})
    client.delete(f"/api/listings/{removed['id']}", headers=owner)
    assert client.get(f"/api/listings/{hidden['id']}").status_code == 404
    assert client.get(f"/api/listings/{removed['id']}").status_code == 404
    assert client.get("/api/listings").json()["total"] == 0


def test_banned_member_still_cannot_browse(client, make_user, db_engine):
    student = make_user(university="AUIS")
    with db_engine.begin() as connection:
        connection.execute(text("UPDATE users SET is_banned = true"))
    assert client.get("/api/listings", headers=student).status_code == 403


def test_protected_actions_still_require_sign_in(client, make_user, post_listing):
    owner = make_user("owner")
    listing = post_listing(owner)
    owner_id = user_id(client, owner)
    attempts = [
        client.post("/api/listings", json={}),
        client.patch(f"/api/listings/{listing['id']}", json={"status": "hidden"}),
        client.post(f"/api/listings/{listing['id']}/confirm"),
        client.delete(f"/api/listings/{listing['id']}"),
        client.get("/api/listings/recommended"),
        client.get("/api/me/listings"),
        client.post("/api/photos", files={"file": ("a.png", b"\x89PNG\r\n\x1a\n" + b"\x00" * 32)}),
        client.post("/api/conversations", json={"userId": owner_id, "listingId": listing["id"]}),
        client.get("/api/conversations"),
        client.post("/api/reports", json={"targetType": "listing", "targetId": listing["id"], "reason": "scam"}),
        client.post("/api/assistant/search", json={"message": "room near AUIS"}),
        client.get("/api/roommates"),
        client.get(f"/api/roommates/{owner_id}"),
        client.get("/api/me/roommate-profile"),
        client.put("/api/me/roommate-profile", json={}),
    ]
    assert [response.status_code for response in attempts] == [401] * len(attempts)
