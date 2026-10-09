from sqlalchemy import text


def test_get_me(client, registered):
    body, headers = registered
    response = client.get("/api/me", headers=headers)
    assert response.status_code == 200
    assert response.json() == body["user"]


def test_get_me_banned(client, registered, db_engine):
    with db_engine.begin() as connection:
        connection.execute(text("UPDATE users SET is_banned = true"))
    response = client.get("/api/me", headers=registered[1])
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ACCOUNT_BANNED"


def test_get_me_deleted_user(client, registered, db_engine):
    with db_engine.begin() as connection:
        connection.execute(text("DELETE FROM users"))
    response = client.get("/api/me", headers=registered[1])
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "PROFILE_NOT_FOUND"


def test_update_profile(client, registered, universities):
    response = client.patch(
        "/api/me",
        headers=registered[1],
        json={
            "fullName": "  Ava R.  ",
            "phone": "+9647701112233",
            "bio": "  Second-year engineering student.  ",
            "phoneVisible": True,
            "language": "ckb",
            "universityId": universities["AUIS"],
        },
    )
    assert response.status_code == 200
    user = response.json()
    assert user["fullName"] == "Ava R."
    assert user["phone"] == "+9647701112233"
    assert user["bio"] == "Second-year engineering student."
    assert user["phoneVisible"] is True
    assert user["language"] == "ckb"
    assert user["universityName"] == "American University of Iraq, Sulaimani"

    # Saved, not just echoed.
    assert client.get("/api/me", headers=registered[1]).json() == user


def test_update_only_touches_sent_fields(client, registered):
    before = registered[0]["user"]
    after = client.patch("/api/me", headers=registered[1], json={"bio": "Hi"}).json()
    assert after == {**before, "bio": "Hi"}


def test_bio_can_be_cleared(client, registered):
    client.patch("/api/me", headers=registered[1], json={"bio": "Hi"})
    assert client.patch("/api/me", headers=registered[1], json={"bio": None}).json()["bio"] is None


def test_update_profile_rules(client, registered):
    headers = registered[1]
    cases = [
        ({}, 400, "VALIDATION_ERROR", "Provide at least one profile field to update."),
        ({"universityId": None}, 400, "UNIVERSITY_REQUIRED", "Students must choose a university."),
        ({"universityId": 99999}, 400, "INVALID_UNIVERSITY", "Choose a listed university."),
        ({"language": "fr"}, 400, "VALIDATION_ERROR", None),
        ({"fullName": None}, 400, "VALIDATION_ERROR", None),
        ({"role": "admin"}, 400, "VALIDATION_ERROR", "Unrecognized field: role."),
        ({"bio": "x" * 501}, 400, "VALIDATION_ERROR", "Bio must be at most 500 characters."),
    ]
    for payload, status, code, message in cases:
        response = client.patch("/api/me", headers=headers, json=payload)
        assert response.status_code == status, payload
        assert response.json()["error"]["code"] == code, payload
        if message:
            assert response.json()["error"]["message"] == message, payload


def test_owner_can_clear_university(client, student_payload, universities):
    student_payload.update(role="owner", email="owner@example.com")
    token = client.post("/api/auth/register", json=student_payload).json()["accessToken"]
    headers = {"Authorization": f"Bearer {token}"}
    assert client.patch("/api/me", headers=headers, json={"universityId": universities["UoS"]}).status_code == 200
    response = client.patch("/api/me", headers=headers, json={"universityId": None})
    assert response.status_code == 200
    assert response.json()["universityId"] is None


def test_update_requires_auth(client):
    response = client.patch("/api/me", json={"bio": "Hi"})
    assert response.status_code == 401


def test_universities_sorted_by_english_name(client):
    response = client.get("/api/universities")
    assert response.status_code == 200
    names = [u["nameEn"] for u in response.json()]
    assert names == sorted(names)
    first = response.json()[0]
    assert set(first) == {"id", "nameEn", "nameCkb", "nameAr", "shortName", "lat", "lng"}
    assert isinstance(first["lat"], float) and isinstance(first["id"], int)
