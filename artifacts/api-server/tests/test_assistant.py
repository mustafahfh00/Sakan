import json

import httpx
import pytest
from sqlalchemy import text

from app import assistant
from app.assistant import Context, Place, parse_rules


@pytest.fixture
def ctx():
    return Context(
        universities=[
            Place(1, "AUIS", ("American University of Iraq, Sulaimani", "american university")),
            Place(2, "KUST", ("Komar University of Science and Technology", "komar")),
        ],
        neighborhoods=[Place(10, "Goizha"), Place(11, "Salim Street")],
        user_gender="female",
        user_university_id=2,
    )


def test_rules_room_near_university(ctx):
    f = parse_rules("Furnished private room under 300k near AUIS for girls", ctx)
    assert (f.type, f.furnished, f.maxRent, f.currency) == ("private_room", "yes", 300000, "IQD")
    assert (f.universityId, f.maxDistanceKm, f.sort, f.forGender) == (1, 3, "distance", "female")


def test_rules_apartment_dollars_people_area(ctx):
    f = parse_rules("apartment for 3 people between $400 and $700 in Goizha", ctx)
    assert (f.type, f.minOccupants, f.minRent, f.maxRent, f.currency, f.neighborhoodId) == (
        "apartment", 3, 400, 700, "USD", 10,
    )


def test_rules_bedrooms_cheapest_and_defaults(ctx):
    f = parse_rules("2 bedroom flat, the cheapest you have", ctx)
    assert (f.type, f.minBedrooms, f.sort, f.maxRent) == ("apartment", 2, "price_asc", None)
    assert f.forGender == "female" and f.universityId == 2  # the student's own gender and university


def test_rules_walking_distance_and_shorthand_amounts(ctx):
    f = parse_rules("shared room walking distance to komar, budget 150 thousand, with 1 roommate", ctx)
    assert (f.type, f.universityId, f.maxDistanceKm, f.maxRent, f.minOccupants) == ("shared_room", 2, 1.5, 150000, 2)
    assert parse_rules("room near my university under 250", ctx).maxRent == 250000  # "250" dinars means 250k


def test_assistant_endpoint_searches_and_logs(client, make_user, post_listing, db_engine):
    owner, student = make_user("owner"), make_user(university="AUIS")
    post_listing(owner, title="Furnished room near AUIS", rentAmount=280000, lat=35.559, lng=45.439)
    post_listing(owner, title="Expensive room", rentAmount=900000)

    reply = client.post("/api/assistant/search", headers=student, json={"message": "furnished room under 300k near AUIS"}).json()
    assert reply["source"] == "rules"
    assert [item["title"] for item in reply["listings"]] == ["Furnished room near AUIS"]
    assert reply["reply"].startswith("I found 1 match")
    assert reply["filters"]["maxRent"] == 300000 and reply["relaxed"] == []
    with db_engine.connect() as connection:
        logged = connection.execute(text("SELECT query_text, result_count, extracted_filters FROM ai_queries")).one()
    assert logged.result_count == 1 and logged.extracted_filters["source"] == "rules"


def test_assistant_relaxes_filters_when_nothing_matches(client, make_user, post_listing):
    owner, student = make_user("owner"), make_user(university="AUIS")
    post_listing(owner, title="Room in Goizha", rentAmount=250000)
    reply = client.post("/api/assistant/search", headers=student,
                        json={"message": "unfurnished room in Raparin under 300k"}).json()
    assert reply["total"] == 1
    assert reply["relaxed"] == ["neighborhoodId", "furnished"]
    assert "so I relaxed the neighborhood and furnishing" in reply["reply"]


def test_openai_extraction_maps_names_to_ids(ctx, monkeypatch):
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["body"] = json.loads(request.content)
        content = json.dumps({"type": "private_room", "maxRent": 250000, "university": "auis",
                              "neighborhood": "Atlantis", "maxDistanceKm": 2, "sort": "distance"})
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(assistant.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")

    import asyncio

    filters, source = asyncio.run(assistant.extract("cheap room near AUIS", ctx))
    assert source == "openai"
    assert (filters.type, filters.maxRent, filters.universityId, filters.maxDistanceKm) == ("private_room", 250000, 1, 2)
    assert filters.neighborhoodId is None  # unknown place dropped, not invented
    assert filters.forGender == "female"
    assert seen["body"]["response_format"] == {"type": "json_object"}


def test_openai_failure_falls_back_to_rules(ctx, monkeypatch):
    real_client = httpx.AsyncClient
    failing = httpx.MockTransport(lambda request: httpx.Response(500, json={"error": "down"}))
    monkeypatch.setattr(assistant.httpx, "AsyncClient", lambda **kw: real_client(transport=failing, **kw))
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")

    import asyncio

    filters, source = asyncio.run(assistant.extract("shared room under 200k", ctx))
    assert source == "rules" and filters.type == "shared_room" and filters.maxRent == 200000
