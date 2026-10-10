import pytest

from .conftest import user_id


@pytest.fixture
def roommate_payload(neighborhoods):
    return {
        "situation": "need_place",
        "budgetMin": 200000,
        "budgetMax": 350000,
        "preferredNeighborhoodIds": [neighborhoods["Goizha"]],
        "moveInDate": "2026-11-01",
        "roommatesWanted": 1,
        "sleepSchedule": "early",
        "cleanliness": 4,
        "smoking": "no",
        "guests": "sometimes",
        "studyNoise": "quiet",
        "cooking": "sometimes",
        "pets": "no",
        "interests": ["reading", "Coffee"],
        "bio": "Second-year engineering student, quiet and tidy.",
    }


@pytest.fixture
def student_with_profile(client, make_user, roommate_payload):
    def make(gender="female", **overrides):
        headers = make_user(university="AUIS", gender=gender)
        response = client.put("/api/me/roommate-profile", headers=headers, json={**roommate_payload, **overrides})
        assert response.status_code == 200, response.json()
        return headers

    return make


def test_create_and_read_profile(client, make_user, roommate_payload, neighborhoods):
    me = make_user(university="UoS")
    assert client.get("/api/me/roommate-profile", headers=me).status_code == 404
    saved = client.put("/api/me/roommate-profile", headers=me, json=roommate_payload).json()
    assert saved["budgetMax"] == 350000
    assert saved["preferredNeighborhoods"][0]["nameEn"] == "Goizha"
    assert saved["isActive"] is True
    assert client.get("/api/me/roommate-profile", headers=me).json() == saved

    updated = client.put("/api/me/roommate-profile", headers=me, json={**roommate_payload, "cleanliness": 5}).json()
    assert updated["cleanliness"] == 5


def test_profile_rules(client, make_user, roommate_payload):
    owner = make_user("owner")
    response = client.put("/api/me/roommate-profile", headers=owner, json=roommate_payload)
    assert response.status_code == 403 and response.json()["error"]["code"] == "STUDENTS_ONLY"

    me = make_user(university="UoS")
    for override, code, message in [
        ({"budgetMin": 500000}, "VALIDATION_ERROR", "Maximum budget can't be less than minimum budget."),
        ({"cleanliness": 9}, "VALIDATION_ERROR", None),
        ({"preferredNeighborhoodIds": [99999]}, "INVALID_NEIGHBORHOOD", None),
        ({"linkedListingId": "00000000-0000-0000-0000-000000000000"}, "INVALID_LISTING", None),
    ]:
        response = client.put("/api/me/roommate-profile", headers=me, json={**roommate_payload, **override})
        assert response.status_code == 400, override
        assert response.json()["error"]["code"] == code, override
        if message:
            assert response.json()["error"]["message"] == message


def test_search_requires_own_profile(client, make_user):
    response = client.get("/api/roommates", headers=make_user(university="UoS"))
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "ROOMMATE_PROFILE_REQUIRED"


def test_matches_sorted_and_filtered(client, student_with_profile, neighborhoods):
    me = student_with_profile()
    good = student_with_profile(situation="have_place")
    poor = student_with_profile(smoking="yes", sleepSchedule="late", cleanliness=1, budgetMin=600000, budgetMax=800000)
    inactive = student_with_profile(isActive=False)
    other_gender = student_with_profile(gender="male")

    page = client.get("/api/roommates", headers=me).json()
    ids = [item["user"]["id"] for item in page["items"]]
    assert ids == [user_id(client, good), user_id(client, poor)]  # best first; inactive and other gender hidden
    assert page["items"][0]["score"] > page["items"][1]["score"]
    assert "situation" in page["items"][0]["highlights"] and "university" in page["items"][0]["highlights"]
    assert page["items"][0]["sharedInterests"] == ["coffee", "reading"]
    assert "smoking" in page["items"][1]["conflicts"]

    assert client.get("/api/roommates", headers=me, params={"minScore": 80}).json()["total"] == 1
    assert client.get("/api/roommates", headers=me, params={"situation": "have_place"}).json()["total"] == 1
    assert client.get("/api/roommates", headers=me, params={"neighborhoodId": neighborhoods["Raparin"]}).json()["total"] == 0
    for hidden in (inactive, other_gender):
        assert client.get(f"/api/roommates/{user_id(client, hidden)}", headers=me).status_code == 404


def test_roommate_detail_and_blocking(client, student_with_profile):
    me = student_with_profile()
    other = student_with_profile(situation="have_place")
    other_id = user_id(client, other)
    detail = client.get(f"/api/roommates/{other_id}", headers=me).json()
    assert detail["user"]["id"] == other_id and detail["profile"]["bio"]

    client.post("/api/blocks", headers=other, json={"userId": user_id(client, me)})
    assert client.get("/api/roommates", headers=me).json()["total"] == 0  # blocked either way
    assert client.get(f"/api/roommates/{other_id}", headers=me).status_code == 404


def test_delete_profile(client, student_with_profile):
    me = student_with_profile()
    assert client.delete("/api/me/roommate-profile", headers=me).status_code == 204
    assert client.get("/api/me/roommate-profile", headers=me).status_code == 404


def test_link_own_listing(client, student_with_profile, roommate_payload, post_listing):
    me = student_with_profile()
    listing = post_listing(me, title="My flat with a free room")
    response = client.put("/api/me/roommate-profile", headers=me, json={**roommate_payload, "situation": "have_place", "linkedListingId": listing["id"]})
    assert response.status_code == 200
    assert response.json()["linkedListingId"] == listing["id"]


def test_recommended_listings(client, student_with_profile, make_user, post_listing, neighborhoods):
    student = student_with_profile(budgetMin=200000, budgetMax=350000)
    owner = make_user("owner")
    best = post_listing(owner, title="Room in Goizha near AUIS", lat=35.559, lng=45.439, rentAmount=300000)
    post_listing(owner, title="Expensive flat far away", type="apartment", rentAmount=2000000, maxOccupants=2,
                 neighborhoodId=neighborhoods["Raparin"], lat=35.62, lng=45.36)
    post_listing(owner, title="Men only room in Goizha", genderPreference="male")
    post_listing(student, title="My own listing in Goizha")

    recommended = client.get("/api/listings/recommended", headers=student).json()
    titles = [item["listing"]["title"] for item in recommended]
    assert titles[0] == best["title"]
    assert set(recommended[0]["reasons"]) >= {"budget", "area", "near_university", "fresh"}
    assert "Men only room in Goizha" not in titles and "My own listing in Goizha" not in titles
