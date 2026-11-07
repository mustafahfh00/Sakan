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


# ---------------------------------------------------------------- search criteria (never saved)
def test_search_criteria_change_ranking_without_touching_profile(client, student_with_profile):
    me = student_with_profile(budgetMin=200000, budgetMax=350000)
    saved = client.get("/api/me/roommate-profile", headers=me).json()
    cheap = student_with_profile(budgetMin=200000, budgetMax=300000)
    pricey = student_with_profile(budgetMin=700000, budgetMax=900000)

    default = [item["user"]["id"] for item in client.get("/api/roommates", headers=me).json()["items"]]
    assert default[0] == user_id(client, cheap)

    # Today I'm looking with a much bigger budget: the ranking follows THIS search...
    bigger = client.get("/api/roommates", headers=me, params={"budgetMin": 650000, "budgetMax": 950000}).json()
    assert bigger["items"][0]["user"]["id"] == user_id(client, pricey)
    assert "budget" in bigger["items"][0]["highlights"]
    # ...and my saved profile is exactly as before.
    assert client.get("/api/me/roommate-profile", headers=me).json() == saved

    # The detail page uses the same criteria, so its score matches the results card.
    detail = client.get(f"/api/roommates/{user_id(client, pricey)}", headers=me, params={"budgetMin": 650000, "budgetMax": 950000})
    assert detail.json()["score"] == bigger["items"][0]["score"]


def test_wanted_traits_hide_dealbreakers_and_count_double(client, student_with_profile):
    me = student_with_profile(smoking="outside")  # I smoke outside myself
    smoker = student_with_profile(smoking="yes")
    outside = student_with_profile(smoking="outside")
    non_smoker = student_with_profile(smoking="no")

    everyone = {item["user"]["id"] for item in client.get("/api/roommates", headers=me).json()["items"]}
    assert everyone == {user_id(client, smoker), user_id(client, outside), user_id(client, non_smoker)}

    # "Non-smokers only" for this search: smokers are hidden even though my own profile says I smoke outside.
    only = client.get("/api/roommates", headers=me, params={"smoking": "no"}).json()
    assert [item["user"]["id"] for item in only["items"]] == [user_id(client, non_smoker)]
    # The clash still shows on the detail page if I open someone directly.
    detail = client.get(f"/api/roommates/{user_id(client, smoker)}", headers=me, params={"smoking": "no"}).json()
    assert "smoking" in detail["conflicts"]


def test_same_university_filter(client, student_with_profile, make_user, roommate_payload):
    me = student_with_profile()  # AUIS
    same = student_with_profile()
    elsewhere = make_user(university="UoS")
    client.put("/api/me/roommate-profile", headers=elsewhere, json=roommate_payload)
    ids = [item["user"]["id"] for item in client.get("/api/roommates", headers=me, params={"sameUniversity": True}).json()["items"]]
    assert ids == [user_id(client, same)]


def test_invalid_criteria(client, student_with_profile):
    me = student_with_profile()
    response = client.get("/api/roommates", headers=me, params={"budgetMin": 500000, "budgetMax": 100000})
    assert response.status_code == 400
    assert client.get("/api/roommates", headers=me, params={"minCleanliness": 9}).status_code == 400


# ---------------------------------------------------------------- public preview (counts only)
def test_preview_counts_only_and_is_public(client, student_with_profile, neighborhoods, universities):
    student_with_profile(budgetMin=200000, budgetMax=350000)
    student_with_profile(budgetMin=500000, budgetMax=700000, situation="have_place", preferredNeighborhoodIds=[neighborhoods["Raparin"]])
    student_with_profile(isActive=False)

    everyone = client.get("/api/roommates/preview").json()
    assert everyone == {"activeStudents": 2, "matching": 2}  # numbers only, nobody's details
    assert client.get("/api/roommates/preview", params={"budgetMax": 400000}).json()["matching"] == 1
    assert client.get("/api/roommates/preview", params={"situation": "have_place"}).json()["matching"] == 1
    assert client.get("/api/roommates/preview", params={"areaIds": [neighborhoods["Raparin"]]}).json()["matching"] == 1
    assert client.get("/api/roommates/preview", params={"universityId": universities["UoS"]}).json()["matching"] == 0


def test_preview_for_signed_in_student_counts_only_possible_matches(client, student_with_profile, make_user):
    student_with_profile(gender="female")
    student_with_profile(gender="male")
    newcomer = make_user(university="AUIS", gender="male")  # no roommate profile yet
    assert client.get("/api/roommates/preview", headers=newcomer).json() == {"activeStudents": 1, "matching": 1}


def test_preview_count_equals_the_real_results(client, student_with_profile):
    """What a guest is told ("4 students fit") must be what they get after signing up."""
    me = student_with_profile(smoking="no")
    student_with_profile(smoking="yes", guests="often")
    student_with_profile(smoking="outside", cleanliness=2)
    student_with_profile(smoking="no", sleepSchedule="late", pets="ok")
    for criteria in [{}, {"smoking": "no"}, {"smoking": "outside"}, {"sleepSchedule": "early"}, {"noPets": True},
                     {"minCleanliness": 4}, {"guests": "rarely"}, {"smoking": "no", "noPets": True}]:
        preview = client.get("/api/roommates/preview", headers=me, params=criteria).json()["matching"]
        results = client.get("/api/roommates", headers=me, params=criteria).json()["total"]
        assert preview == results, criteria
