"""The mobile app's API client is generated from lib/api-spec/openapi.yaml.

These tests check that the FastAPI server implements exactly that contract, so
the app keeps working without regenerating anything.
"""

from pathlib import Path

import pytest
import yaml
from jsonschema import Draft202012Validator

SPEC_PATH = Path(__file__).resolve().parents[3] / "lib" / "api-spec" / "openapi.yaml"
SPEC = yaml.safe_load(SPEC_PATH.read_text())
HTTP_METHODS = {"get", "post", "put", "patch", "delete"}


def assert_matches(schema_name: str, instance) -> None:
    schema = {"$ref": f"#/components/schemas/{schema_name}", "components": SPEC["components"]}
    errors = list(Draft202012Validator(schema).iter_errors(instance))
    assert not errors, [e.message for e in errors]


def test_every_spec_operation_is_implemented(client):
    served = client.get("/api/openapi.json").json()["paths"]
    for path, operations in SPEC["paths"].items():
        for method, operation in operations.items():
            if method not in HTTP_METHODS:
                continue  # e.g. path-level "parameters"
            assert f"/api{path}" in served, path
            assert method in served[f"/api{path}"], (method, path)
            assert served[f"/api{path}"][method]["operationId"] == operation["operationId"]


@pytest.mark.parametrize("schema_name", ["UserProfile", "University"])
def test_response_fields_match_spec_exactly(client, registered, schema_name):
    body = registered[0]["user"] if schema_name == "UserProfile" else client.get("/api/universities").json()[0]
    assert set(body) == set(SPEC["components"]["schemas"][schema_name]["properties"])


def test_responses_validate_against_spec(client, registered, student_payload):
    body, headers = registered
    assert_matches("AuthResponse", body)
    assert_matches("HealthStatus", client.get("/api/healthz").json())
    assert_matches("UserProfile", client.get("/api/me", headers=headers).json())
    assert_matches("UserProfile", client.patch("/api/me", headers=headers, json={"bio": None}).json())
    assert_matches(
        "AuthResponse",
        client.post("/api/auth/login", json={"email": student_payload["email"], "password": student_payload["password"]}).json(),
    )
    for university in client.get("/api/universities").json():
        assert_matches("University", university)


def test_listing_responses_validate_against_spec(client, make_user, neighborhoods, universities):
    owner = make_user("owner")
    student = make_user(university="AUIS")
    photo = client.post(
        "/api/photos", headers=owner, files={"file": ("a.png", b"\x89PNG\r\n\x1a\n" + b"\x00" * 32)}
    ).json()
    assert_matches("PhotoUploadResult", photo)

    created = client.post(
        "/api/listings",
        headers=owner,
        json={
            "type": "private_room",
            "title": "Private room in Goizha",
            "description": "Quiet furnished room in a shared flat near shops.",
            "rentAmount": 250000,
            "bedrooms": 1,
            "bathrooms": 1,
            "furnished": "yes",
            "maxOccupants": 1,
            "neighborhoodId": neighborhoods["Goizha"],
            "addressText": "Goizha",
            "availableFrom": "2026-11-01",
            "photos": [photo["url"]],
        },
    ).json()
    assert_matches("ListingDetail", created)
    assert_matches("ListingDetail", client.get(f"/api/listings/{created['id']}", headers=student).json())
    assert_matches("ListingDetail", client.get(f"/api/listings/{created['id']}").json())  # as a guest
    assert_matches("ListingPage", client.get("/api/listings", params={"amenities": ["AC"]}).json())
    assert_matches(
        "ListingDetail",
        client.patch(f"/api/listings/{created['id']}", headers=owner, json={"status": "rented"}).json(),
    )
    assert_matches("ListingDetail", client.post(f"/api/listings/{created['id']}/confirm", headers=owner).json())
    assert_matches(
        "ListingPage",
        client.get("/api/listings", headers=student, params={"universityId": universities["AUIS"], "sort": "distance"}).json(),
    )
    for summary in client.get("/api/me/listings", headers=owner).json():
        assert_matches("ListingSummary", summary)
    for neighborhood in client.get("/api/neighborhoods").json():
        assert_matches("Neighborhood", neighborhood)


def test_social_and_admin_responses_validate_against_spec(client, make_user, make_admin, post_listing, neighborhoods):
    from .conftest import user_id

    profile = {
        "situation": "need_place", "budgetMin": 200000, "budgetMax": 350000, "moveInDate": "2026-11-01",
        "sleepSchedule": "early", "cleanliness": 4, "smoking": "no", "guests": "sometimes", "studyNoise": "quiet",
        "cooking": "sometimes", "pets": "no", "bio": "Quiet engineering student.",
        "preferredNeighborhoodIds": [neighborhoods["Goizha"]],
    }
    a, b, owner, admin = make_user(university="AUIS"), make_user(university="AUIS"), make_user("owner"), make_admin()
    assert_matches("RoommateProfile", client.put("/api/me/roommate-profile", headers=a, json=profile).json())
    client.put("/api/me/roommate-profile", headers=b, json={**profile, "situation": "have_place"})
    assert_matches("RoommatePage", client.get("/api/roommates", headers=a).json())
    criteria = {"mySituation": "have_place", "budgetMax": 500000, "areaIds": [neighborhoods["Goizha"]], "smoking": "no"}
    assert_matches("RoommatePage", client.get("/api/roommates", headers=a, params=criteria).json())
    assert_matches("RoommateMatch", client.get(f"/api/roommates/{user_id(client, b)}", headers=a).json())
    assert_matches("RoommateMatch", client.get(f"/api/roommates/{user_id(client, b)}", headers=a, params=criteria).json())
    assert_matches("RoommatePreview", client.get("/api/roommates/preview", params={"budgetMax": 500000}).json())

    listing = post_listing(owner)
    for item in client.get("/api/listings/recommended", headers=a).json():
        assert_matches("RecommendedListing", item)
    answers = {"basedOn": "answers", "budgetMax": 400000, "areaIds": [neighborhoods["Goizha"]], "groupSize": 2, "type": "private_room"}
    for item in client.get("/api/listings/recommended", headers=a, params=answers).json():
        assert_matches("RecommendedListing", item)

    conversation = client.post("/api/conversations", headers=a, json={"userId": user_id(client, owner), "listingId": listing["id"]}).json()
    assert_matches("Conversation", conversation)
    message = client.post(f"/api/conversations/{conversation['id']}/messages", headers=owner,
                          json={"body": "Yes, still free", "sharedListingId": listing["id"]}).json()
    assert_matches("Message", message)
    assert_matches("MessagePage", client.get(f"/api/conversations/{conversation['id']}/messages", headers=a).json())
    for item in client.get("/api/conversations", headers=a).json():
        assert_matches("Conversation", item)
    assert_matches("UnreadCount", client.get("/api/me/unread-count", headers=a).json())
    client.post("/api/blocks", headers=a, json={"userId": user_id(client, b)})
    for item in client.get("/api/blocks", headers=a).json():
        assert_matches("BlockedUser", item)

    report = client.post("/api/reports", headers=a, json={"targetType": "message", "targetId": message["id"], "reason": "other"}).json()
    assert_matches("Report", report)
    for item in client.get("/api/admin/reports", headers=admin).json():
        assert_matches("AdminReport", item)
    assert_matches("Report", client.post(f"/api/admin/reports/{report['id']}/resolve", headers=admin, json={"action": "dismiss"}).json())
    client.post("/api/feedback", headers=a, json={"rating": 5, "text": "Love it"})
    for item in client.get("/api/admin/feedback", headers=admin).json():
        assert_matches("Feedback", item)
    assert_matches("AdminStats", client.get("/api/admin/stats", headers=admin).json())
    assert_matches("AssistantReply", client.post("/api/assistant/search", headers=a, json={"message": "room under 400k near AUIS"}).json())


def test_errors_validate_against_spec(client):
    responses = [
        client.get("/api/me"),
        client.post("/api/auth/login", json={}),
        client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "x"}),
        client.get("/api/missing"),
    ]
    for response in responses:
        assert_matches("ErrorEnvelope", response.json())
