"""'Homes picked for you': recommendations from the answers to a few questions (basedOn=answers).

The answers replace the roommate profile for that request only — they are never saved — and a
student doesn't need a roommate profile at all to get recommendations this way.
"""

import pytest


@pytest.fixture
def homes(make_user, post_listing, neighborhoods):
    owner = make_user("owner")
    return {
        "cheap_goizha": post_listing(owner, title="Cheap room in Goizha", rentAmount=200000, lat=35.559, lng=45.439),
        "pricey_raparin": post_listing(owner, title="Pricey room in Raparin", rentAmount=700000,
                                       neighborhoodId=neighborhoods["Raparin"], lat=35.62, lng=45.36),
        "flat_for_four": post_listing(owner, title="Flat for four", type="apartment", rentAmount=1000000, bedrooms=3,
                                      maxOccupants=4, neighborhoodId=neighborhoods["Raparin"], lat=35.62, lng=45.36),
    }


def titles(response):
    assert response.status_code == 200, response.json()
    return [item["listing"]["title"] for item in response.json()]


def test_answers_drive_the_ranking_without_a_roommate_profile(client, make_user, homes, neighborhoods, universities):
    student = make_user(university="AUIS")  # no roommate profile
    assert client.get("/api/me/roommate-profile", headers=student).status_code == 404

    cheap = client.get("/api/listings/recommended", headers=student, params={
        "basedOn": "answers", "budgetMax": 300000, "areaIds": [neighborhoods["Goizha"]], "universityId": universities["AUIS"],
    })
    assert titles(cheap)[0] == "Cheap room in Goizha"
    assert {"budget", "area", "near_university"} <= set(cheap.json()[0]["reasons"])

    # Another day, another budget and area: the ranking follows the new answers.
    pricey = client.get("/api/listings/recommended", headers=student, params={
        "basedOn": "answers", "budgetMin": 600000, "budgetMax": 800000, "areaIds": [neighborhoods["Raparin"]],
    })
    assert titles(pricey)[0] == "Pricey room in Raparin"
    assert "near_university" not in pricey.json()[0]["reasons"]  # no university chosen this time


def test_answers_never_change_the_roommate_profile(client, make_user, homes, neighborhoods):
    student = make_user(university="AUIS")
    profile = {
        "situation": "need_place", "budgetMin": 150000, "budgetMax": 250000, "moveInDate": "2026-11-01",
        "sleepSchedule": "early", "cleanliness": 4, "smoking": "no", "guests": "sometimes", "studyNoise": "quiet",
        "cooking": "sometimes", "pets": "no", "bio": "Quiet engineering student.",
    }
    saved = client.put("/api/me/roommate-profile", headers=student, json=profile).json()
    client.get("/api/listings/recommended", headers=student, params={"basedOn": "answers", "budgetMin": 600000, "budgetMax": 900000})
    assert client.get("/api/me/roommate-profile", headers=student).json() == saved
    # Without answers it still uses the profile (cheap room fits the saved budget).
    assert "budget" in client.get("/api/listings/recommended", headers=student).json()[0]["reasons"]


def test_type_and_group_size(client, make_user, homes):
    student = make_user(university="AUIS")
    only_flats = titles(client.get("/api/listings/recommended", headers=student,
                                   params={"basedOn": "answers", "type": "apartment", "groupSize": 4, "budgetMax": 300000}))
    assert only_flats == ["Flat for four"]  # 1,000,000 split between 4 = 250,000 each
    reasons = client.get("/api/listings/recommended", headers=student,
                         params={"basedOn": "answers", "type": "apartment", "groupSize": 4, "budgetMax": 300000}).json()[0]["reasons"]
    assert {"budget", "fits_group"} <= set(reasons)


def test_invalid_answers_and_sign_in(client, make_user):
    student = make_user(university="AUIS")
    bad = client.get("/api/listings/recommended", headers=student, params={"basedOn": "answers", "budgetMin": 500000, "budgetMax": 100000})
    assert bad.status_code == 400
    assert client.get("/api/listings/recommended", headers=student, params={"basedOn": "nonsense"}).status_code == 400
    assert client.get("/api/listings/recommended", params={"basedOn": "answers"}).status_code == 401
