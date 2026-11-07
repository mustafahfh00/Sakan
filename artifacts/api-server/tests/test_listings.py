import datetime as dt
import struct
import zlib

import pytest
from sqlalchemy import text


def png_bytes() -> bytes:
    """A real 1x1 PNG."""
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    header = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(b"\x00\xff\x00\x00")) + chunk(b"IEND", b"")


@pytest.fixture
def listing_payload(neighborhoods):
    return {
        "type": "apartment",
        "title": "Sunny two-bedroom near AUIS",
        "description": "Bright, furnished apartment with a separate kitchen and a balcony.",
        "rentAmount": 650000,
        "currency": "IQD",
        "billsIncluded": ["water", "internet"],
        "deposit": 650000,
        "bedrooms": 2,
        "bathrooms": 1,
        "floor": 3,
        "furnished": "yes",
        "maxOccupants": 3,
        "genderPreference": "any",
        "neighborhoodId": neighborhoods["Goizha"],
        "addressText": "Goizha, near the main road",
        "lat": 35.559,
        "lng": 45.439,
        "showExactLocation": False,
        "amenities": ["AC", "kitchen", "balcony"],
        "availableFrom": "2026-11-01",
        "photos": ["https://images.example.com/a.jpg", "https://images.example.com/b.jpg"],
    }


@pytest.fixture
def owner(make_user):
    return make_user("owner")


@pytest.fixture
def create(client, owner, listing_payload):
    def create_listing(headers=None, **overrides):
        response = client.post("/api/listings", headers=headers or owner, json={**listing_payload, **overrides})
        assert response.status_code == 201, response.json()
        return response.json()

    return create_listing


def search(client, headers, **params):
    response = client.get("/api/listings", headers=headers, params=params)
    assert response.status_code == 200, response.json()
    return response.json()


def titles(page):
    return [item["title"] for item in page["items"]]


# ---------------------------------------------------------------- create / read
def test_create_listing(create):
    listing = create()
    assert listing["isMine"] is True
    assert listing["status"] == "active"
    assert listing["viewCount"] == 0
    assert listing["neighborhood"]["nameEn"] == "Goizha"
    assert [p["url"] for p in listing["photos"]] == ["https://images.example.com/a.jpg", "https://images.example.com/b.jpg"]
    assert listing["coverPhotoUrl"] == "https://images.example.com/a.jpg"
    # The owner always sees the exact pin.
    assert listing["location"] == {"lat": 35.559, "lng": 45.439, "approximate": False}
    assert listing["availableFrom"] == "2026-11-01"


def test_other_users_see_approximate_location_and_hidden_phone(client, create, make_user, db_engine):
    listing = create()
    student = make_user(university="AUIS")
    seen = client.get(f"/api/listings/{listing['id']}", headers=student).json()
    assert seen["isMine"] is False
    assert seen["location"] == {"lat": 35.587, "lng": 45.445, "approximate": True}  # Goizha centre
    assert seen["owner"]["phone"] is None
    assert seen["distanceKm"] == pytest.approx(0.0, abs=0.2)  # to the student's own university
    assert seen["viewCount"] == 1

    with db_engine.begin() as connection:
        connection.execute(text("UPDATE users SET phone_visible = true WHERE role = 'owner'"))
        connection.execute(text("UPDATE listings SET show_exact_location = true"))
    seen = client.get(f"/api/listings/{listing['id']}", headers=student).json()
    assert seen["owner"]["phone"].startswith("+964")
    assert seen["location"]["approximate"] is False
    assert seen["viewCount"] == 2


def test_owner_views_are_not_counted(client, create, owner):
    listing = create()
    client.get(f"/api/listings/{listing['id']}", headers=owner)
    assert client.get(f"/api/listings/{listing['id']}", headers=owner).json()["viewCount"] == 0


def test_listing_validation(client, owner, listing_payload):
    cases = [
        ({"title": "Flat"}, "Title must be at least 5 characters."),
        ({"rentAmount": 0}, "Rent must be more than 0."),
        ({"lng": None}, "Set both latitude and longitude, or neither."),
        ({"lat": 40.0}, "Latitude must be at most 36.6."),
        ({"amenities": ["pool"]}, None),
        ({"photos": ["http://insecure.example.com/a.jpg"]}, "Photos must be uploaded through the app or use an https:// link."),
        ({"availableFrom": "next week"}, "Available from must be a date like 2026-11-01."),
        ({"ownerId": "someone-else"}, "Unrecognized field: ownerId."),
    ]
    for override, message in cases:
        response = client.post("/api/listings", headers=owner, json={**listing_payload, **override})
        assert response.status_code == 400, override
        assert response.json()["error"]["code"] == "VALIDATION_ERROR", override
        if message:
            assert response.json()["error"]["message"] == message, override


def test_unknown_neighborhood(client, owner, listing_payload):
    response = client.post("/api/listings", headers=owner, json={**listing_payload, "neighborhoodId": 99999})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_NEIGHBORHOOD"


def test_browsing_is_public_but_posting_requires_sign_in(client):
    # Guests can browse (see tests/test_guest_access.py), but every change needs an account.
    assert client.get("/api/listings").status_code == 200
    assert client.post("/api/listings", json={}).status_code == 401
    # A token that is sent but invalid is rejected rather than silently treated as a guest.
    assert client.get("/api/listings", headers={"Authorization": "Bearer nonsense"}).status_code == 401


def test_banned_user_cannot_post(client, owner, listing_payload, db_engine):
    with db_engine.begin() as connection:
        connection.execute(text("UPDATE users SET is_banned = true"))
    response = client.post("/api/listings", headers=owner, json=listing_payload)
    assert response.status_code == 403


# ---------------------------------------------------------------- search
@pytest.fixture
def catalogue(create, neighborhoods):
    """Four listings with different prices, types, places and audiences."""
    near = create(title="Near AUIS apartment", rentAmount=650000, bedrooms=2)
    far = create(
        title="Far shared room", type="shared_room", rentAmount=150000, bedrooms=1, furnished="no",
        genderPreference="male", neighborhoodId=neighborhoods["Raparin"], lat=35.60, lng=45.38,
        availableFrom="2026-12-15",
    )
    female = create(
        title="Private room for a female student", type="private_room", rentAmount=250000, bedrooms=1,
        genderPreference="female", lat=None, lng=None,  # placed at the Goizha centre
    )
    dollars = create(title="Dollar priced studio", rentAmount=400, currency="USD", bedrooms=1)
    return {"near": near, "far": far, "female": female, "dollars": dollars}


def test_search_filters(client, catalogue, make_user, neighborhoods):
    me = make_user("owner")
    assert search(client, me)["total"] == 4
    assert titles(search(client, me, type="shared_room")) == ["Far shared room"]
    assert set(titles(search(client, me, minRent=200000, maxRent=700000))) == {
        "Near AUIS apartment",
        "Private room for a female student",
    }
    assert titles(search(client, me, currency="USD")) == ["Dollar priced studio"]
    assert titles(search(client, me, minBedrooms=2)) == ["Near AUIS apartment"]
    assert titles(search(client, me, furnished="no")) == ["Far shared room"]
    assert titles(search(client, me, neighborhoodId=neighborhoods["Raparin"])) == ["Far shared room"]
    assert "Far shared room" not in titles(search(client, me, availableBy="2026-12-01"))
    # forGender=female: listings for women or anyone, never men-only.
    for_women = titles(search(client, me, forGender="female"))
    assert "Private room for a female student" in for_women and "Far shared room" not in for_women
    assert "Private room for a female student" not in titles(search(client, me, forGender="male"))


def test_search_text(client, catalogue, owner):
    assert titles(search(client, owner, q="female")) == ["Private room for a female student"]
    assert search(client, owner, q="raparin")["total"] == 1  # matches the neighborhood name
    assert search(client, owner, q="100%")["total"] == 0  # % is literal, not a wildcard


def test_search_by_distance_to_university(client, catalogue, owner, universities):
    page = search(client, owner, universityId=universities["AUIS"], sort="distance")
    distances = [item["distanceKm"] for item in page["items"]]
    assert distances == sorted(distances)
    assert page["items"][0]["title"] in ("Near AUIS apartment", "Dollar priced studio")
    assert page["items"][-1]["title"] == "Far shared room"

    within_1km = titles(search(client, owner, universityId=universities["AUIS"], maxDistanceKm=1))
    assert "Far shared room" not in within_1km and "Near AUIS apartment" in within_1km
    assert search(client, owner)["items"][0]["distanceKm"] is None  # no university, no distance


def test_search_sorting_and_paging(client, catalogue, owner):
    iqd = titles(search(client, owner, currency="IQD", sort="price_asc"))
    assert iqd == ["Far shared room", "Private room for a female student", "Near AUIS apartment"]
    assert titles(search(client, owner, currency="IQD", sort="price_desc")) == list(reversed(iqd))

    first = search(client, owner, limit=2, offset=0)
    second = search(client, owner, limit=2, offset=2)
    assert first["total"] == second["total"] == 4
    assert len(first["items"]) == len(second["items"]) == 2
    assert not set(titles(first)) & set(titles(second))


def test_search_rejects_bad_filters(client, owner):
    cases = [
        ({"maxDistanceKm": 2}, "Choose a university to search by distance."),
        ({"sort": "distance"}, "Choose a university to search by distance."),
        ({"minRent": 500, "maxRent": 100}, "Minimum rent can't be more than maximum rent."),
        ({"limit": 500}, "Page size must be at most 50."),
        ({"universityId": 99999}, "Choose a listed university."),
    ]
    for params, message in cases:
        response = client.get("/api/listings", headers=owner, params=params)
        assert response.status_code == 400, params
        assert response.json()["error"]["message"] == message, params


def test_search_hides_unavailable_listings(client, catalogue, owner, make_user, db_engine):
    client.patch(f"/api/listings/{catalogue['near']['id']}", headers=owner, json={"status": "rented"})
    client.patch(f"/api/listings/{catalogue['far']['id']}", headers=owner, json={"status": "hidden"})
    client.delete(f"/api/listings/{catalogue['female']['id']}", headers=owner)
    assert titles(search(client, owner)) == ["Dollar priced studio"]

    with db_engine.begin() as connection:
        connection.execute(text("UPDATE users SET is_banned = true WHERE role = 'owner'"))
    other = make_user(university="UoS")
    assert search(client, other)["total"] == 0  # banned owner's listings disappear


# ---------------------------------------------------------------- owner actions
def test_update_listing(client, create, owner):
    listing = create()
    response = client.patch(
        f"/api/listings/{listing['id']}",
        headers=owner,
        json={"title": "Renovated two-bedroom", "rentAmount": 700000, "photos": ["https://images.example.com/c.jpg"], "floor": None},
    )
    assert response.status_code == 200
    updated = response.json()
    assert updated["title"] == "Renovated two-bedroom"
    assert updated["rentAmount"] == 700000
    assert updated["floor"] is None
    assert [p["url"] for p in updated["photos"]] == ["https://images.example.com/c.jpg"]
    assert updated["bedrooms"] == listing["bedrooms"]  # untouched


def test_update_rules(client, create, owner, make_user):
    listing = create()
    stranger = make_user("owner")
    response = client.patch(f"/api/listings/{listing['id']}", headers=stranger, json={"title": "Not mine at all"})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "NOT_LISTING_OWNER"

    for payload, message in [
        ({}, "Provide at least one listing field to update."),
        ({"title": None}, "title cannot be empty."),
        ({"status": "removed"}, None),
        ({"lat": 35.5}, "Set both latitude and longitude, or neither."),
    ]:
        response = client.patch(f"/api/listings/{listing['id']}", headers=owner, json=payload)
        assert response.status_code == 400, payload
        if message:
            assert response.json()["error"]["message"] == message, payload


def test_hidden_listing_visible_only_to_owner(client, create, owner, make_user):
    listing = create()
    client.patch(f"/api/listings/{listing['id']}", headers=owner, json={"status": "hidden"})
    other = make_user("owner")
    assert client.get(f"/api/listings/{listing['id']}", headers=other).status_code == 404
    assert client.get(f"/api/listings/{listing['id']}", headers=owner).json()["status"] == "hidden"


def test_confirm_refreshes_listing(client, create, owner, db_engine):
    listing = create()
    with db_engine.begin() as connection:
        connection.execute(text("UPDATE listings SET last_confirmed_at = now() - interval '40 days', status = 'rented'"))
    response = client.post(f"/api/listings/{listing['id']}/confirm", headers=owner)
    assert response.status_code == 200
    confirmed = response.json()
    assert confirmed["status"] == "active"
    confirmed_at = dt.datetime.fromisoformat(confirmed["lastConfirmedAt"].replace("Z", "+00:00"))
    assert dt.datetime.now(dt.timezone.utc) - confirmed_at < dt.timedelta(minutes=1)


def test_delete_listing(client, create, owner, make_user):
    listing = create()
    stranger = make_user("owner")
    assert client.delete(f"/api/listings/{listing['id']}", headers=stranger).status_code == 403
    response = client.delete(f"/api/listings/{listing['id']}", headers=owner)
    assert response.status_code == 204
    assert client.get(f"/api/listings/{listing['id']}", headers=owner).status_code == 404
    assert client.delete(f"/api/listings/{listing['id']}", headers=owner).status_code == 404
    assert client.get("/api/me/listings", headers=owner).json() == []


def test_my_listings(client, create, owner, make_user):
    first = create(title="First listing posted")
    second = create(title="Second listing posted")
    client.patch(f"/api/listings/{first['id']}", headers=owner, json={"status": "hidden"})
    create(headers=make_user("owner"), title="Someone else's listing")
    mine = client.get("/api/me/listings", headers=owner).json()
    assert [item["id"] for item in mine] == [second["id"], first["id"]]
    assert mine[1]["status"] == "hidden"


def test_unknown_listing(client, owner):
    response = client.get("/api/listings/00000000-0000-0000-0000-000000000000", headers=owner)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "LISTING_NOT_FOUND"


# ---------------------------------------------------------------- photos
def upload(client, headers, data: bytes, name="photo.png"):
    return client.post("/api/photos", headers=headers, files={"file": (name, data, "application/octet-stream")})


def test_upload_and_serve_photo(client, owner, create):
    response = upload(client, owner, png_bytes())
    assert response.status_code == 201
    url = response.json()["url"]
    assert url.startswith("/api/photos/")

    served = client.get(url)  # no token needed: <Image> can't send one
    assert served.status_code == 200
    assert served.content == png_bytes()
    assert served.headers["content-type"] == "image/png"
    assert "immutable" in served.headers["cache-control"]
    assert served.headers["cross-origin-resource-policy"] == "cross-origin"

    listing = create(photos=[url])
    assert listing["coverPhotoUrl"] == url


def test_upload_rejects_non_images_and_large_files(client, owner):
    response = upload(client, owner, b"%PDF-1.7 not an image", "cv.jpg")
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "UNSUPPORTED_PHOTO"

    response = upload(client, owner, b"\xff\xd8\xff" + b"0" * (5 * 1024 * 1024))
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "PHOTO_TOO_LARGE"

    assert client.post("/api/photos", files={"file": ("a.png", png_bytes())}).status_code == 401


def test_cannot_use_someone_elses_or_missing_photo(client, owner, make_user, listing_payload):
    other_url = upload(client, make_user("owner"), png_bytes()).json()["url"]
    for url in (other_url, "/api/photos/00000000-0000-0000-0000-000000000000"):
        response = client.post("/api/listings", headers=owner, json={**listing_payload, "photos": [url]})
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "INVALID_PHOTO"


def test_missing_photo(client):
    response = client.get("/api/photos/00000000-0000-0000-0000-000000000000")
    assert response.status_code == 404


def test_neighborhoods(client):
    response = client.get("/api/neighborhoods")
    assert response.status_code == 200
    names = [n["nameEn"] for n in response.json()]
    assert names == sorted(names) and "Goizha" in names
