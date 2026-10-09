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


def test_errors_validate_against_spec(client):
    responses = [
        client.get("/api/me"),
        client.post("/api/auth/login", json={}),
        client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "x"}),
        client.get("/api/missing"),
    ]
    for response in responses:
        assert_matches("ErrorEnvelope", response.json())
