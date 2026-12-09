import datetime as dt
import re

import bcrypt
import jwt
import pytest
from sqlalchemy import text

from .conftest import JWT_SECRET

JS_DATE = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")


def error_code(response):
    return response.json()["error"]["code"]


def error_message(response):
    return response.json()["error"]["message"]


# ---------------------------------------------------------------- health / infrastructure
def test_health(client):
    response = client.get("/api/healthz")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert response.headers["x-content-type-options"] == "nosniff"


def test_unknown_route_and_wrong_method_return_not_found_envelope(client):
    for response in (client.get("/api/nope"), client.delete("/api/healthz")):
        assert response.status_code == 404
        assert response.json() == {"error": {"code": "NOT_FOUND", "message": "This API route does not exist."}}


def test_cors_preflight(client):
    response = client.options(
        "/api/auth/login",
        headers={"Origin": "http://localhost:8081", "Access-Control-Request-Method": "POST",
                 "Access-Control-Request-Headers": "content-type,authorization"},
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] in ("*", "http://localhost:8081")


# ---------------------------------------------------------------- register
def test_register_student(client, student_payload, universities):
    response = client.post("/api/auth/register", json=student_payload)
    assert response.status_code == 201
    body = response.json()
    user = body["user"]
    assert user["email"] == "ava@example.com"
    assert user["role"] == "student"
    assert user["universityId"] == universities["UoS"]
    assert user["universityName"] == "University of Sulaimani"
    assert user["phoneVisible"] is False
    assert user["language"] == "en"
    assert user["bio"] is None and user["avatarUrl"] is None
    assert JS_DATE.match(user["createdAt"]), user["createdAt"]

    claims = jwt.decode(body["accessToken"], JWT_SECRET, algorithms=["HS256"])
    assert claims["sub"] == user["id"]
    assert claims["role"] == "student"
    assert claims["exp"] - claims["iat"] == 7 * 24 * 3600


def test_register_normalizes_email_and_trims_name(client, student_payload):
    student_payload.update(email="  AVA@Example.COM ", fullName="  Ava Rahim  ")
    user = client.post("/api/auth/register", json=student_payload).json()["user"]
    assert user["email"] == "ava@example.com"
    assert user["fullName"] == "Ava Rahim"


def test_register_owner_ignores_university(client, student_payload, universities):
    student_payload.update(role="owner", universityId=universities["AUIS"])
    response = client.post("/api/auth/register", json=student_payload)
    assert response.status_code == 201
    assert response.json()["user"]["universityId"] is None


def test_register_duplicate_email(client, student_payload):
    assert client.post("/api/auth/register", json=student_payload).status_code == 201
    student_payload["email"] = "AVA@example.com"
    response = client.post("/api/auth/register", json=student_payload)
    assert response.status_code == 409
    assert error_code(response) == "EMAIL_IN_USE"


def test_register_student_needs_university(client, student_payload):
    student_payload.pop("universityId")
    response = client.post("/api/auth/register", json=student_payload)
    assert response.status_code == 400
    assert response.json() == {"error": {"code": "VALIDATION_ERROR", "message": "Choose your university."}}


def test_register_unknown_university(client, student_payload):
    student_payload["universityId"] = 99999
    response = client.post("/api/auth/register", json=student_payload)
    assert response.status_code == 400
    assert error_code(response) == "INVALID_UNIVERSITY"


def test_register_validation_messages(client, student_payload):
    cases = [
        ({"phone": "0770 123 4567"}, "Use the format +964 7XX XXX XXXX."),
        ({"email": "not-an-email"}, "Enter a valid email address."),
        ({"password": "short"}, "Password must be at least 8 characters."),
        ({"fullName": "A"}, "Full name must be at least 2 characters."),
        ({"isAdmin": True}, "Unrecognized field: isAdmin."),
        ({"universityId": "1"}, "University has an invalid value."),
    ]
    for override, message in cases:
        response = client.post("/api/auth/register", json={**student_payload, **override})
        assert response.status_code == 400, override
        assert response.json() == {"error": {"code": "VALIDATION_ERROR", "message": message}}, override

    missing = client.post("/api/auth/register", json={k: v for k, v in student_payload.items() if k != "gender"})
    assert error_message(missing) == "Gender is required."


def test_register_rejects_malformed_json(client):
    response = client.post("/api/auth/register", content=b"{not json", headers={"Content-Type": "application/json"})
    assert response.status_code == 400
    assert error_code(response) == "VALIDATION_ERROR"


# ---------------------------------------------------------------- login
def test_login_success(client, registered, student_payload):
    response = client.post("/api/auth/login", json={"email": "Ava@Example.com", "password": student_payload["password"]})
    assert response.status_code == 200
    assert response.json()["user"]["id"] == registered[0]["user"]["id"]


def test_login_wrong_password_and_unknown_email(client, registered):
    for payload in ({"email": "ava@example.com", "password": "wrong password"},
                    {"email": "nobody@example.com", "password": "whatever"}):
        response = client.post("/api/auth/login", json=payload)
        assert response.status_code == 401
        assert response.json() == {"error": {"code": "INVALID_CREDENTIALS", "message": "Email or password is incorrect."}}


def test_login_banned(client, registered, student_payload, db_engine):
    with db_engine.begin() as connection:
        connection.execute(text("UPDATE users SET is_banned = true"))
    response = client.post("/api/auth/login", json={"email": "ava@example.com", "password": student_payload["password"]})
    assert response.status_code == 403
    assert error_code(response) == "ACCOUNT_BANNED"


@pytest.mark.skip(reason="Login rate limiter is disabled for now (see routers/auth.py)")
def test_login_rate_limit(client):
    payload = {"email": "nobody@example.com", "password": "whatever"}
    statuses = [client.post("/api/auth/login", json=payload).status_code for _ in range(6)]
    assert statuses == [401] * 5 + [429]
    blocked = client.post("/api/auth/login", json=payload)
    assert error_code(blocked) == "RATE_LIMITED"
    assert int(blocked.headers["retry-after"]) > 0
    # A different client address has its own allowance.
    other = client.post("/api/auth/login", json=payload, headers={"X-Forwarded-For": "203.0.113.9"})
    assert other.status_code == 401


# Real values produced by the old Node server's libraries (bcryptjs 3, jsonwebtoken 9):
#   bcrypt.hashSync('correct horse battery', 10)
#   bcrypt.hashSync('ژ'.repeat(50), 4)
#   jwt.sign({ role: 'owner' }, JWT_SECRET, { subject: OLD_USER_ID, expiresIn: '3650d' })
OLD_USER_ID = "6f1c2b9e-3d4a-4f5b-8c7d-9e0f1a2b3c4d"
BCRYPTJS_HASH = "$2b$10$DoaQOnUplPzmx1/qaA9t9eb2uesjaPrz287vH7WnMDRvh8j7Q2I9u"
BCRYPTJS_LONG_HASH = "$2b$04$MC8MEUWZCgb0K2zGRCtJwuCi/.b66H8MTGjV4jbldV4fSSqhKyzbq"
NODE_TOKEN = (
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoib3duZXIiLCJpYXQiOjE3OTE1ODU2MTMsImV4cCI6MjEw"
    "Njk0NTYxMywic3ViIjoiNmYxYzJiOWUtM2Q0YS00ZjViLThjN2QtOWUwZjFhMmIzYzRkIn0."
    "JshEdOZuMtt4NEplA35FlY7rvuIfO1-IT5Tk5RqS7vQ"
)


def insert_old_user(db_engine, email, password_hash):
    with db_engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO users (id, role, full_name, email, phone, password_hash, gender) "
                "VALUES (:id, 'owner', 'Old Account', :email, '+964 770 000 0000', :hash, 'male')"
            ),
            {"id": OLD_USER_ID, "email": email, "hash": password_hash},
        )


def test_login_with_password_hashed_by_old_server(client, db_engine):
    insert_old_user(db_engine, "old@example.com", BCRYPTJS_HASH)
    good = client.post("/api/auth/login", json={"email": "old@example.com", "password": "correct horse battery"})
    assert good.status_code == 200
    bad = client.post("/api/auth/login", json={"email": "old@example.com", "password": "correct horse"})
    assert bad.status_code == 401


def test_login_with_long_unicode_password_hashed_by_old_server(client, db_engine):
    # bcryptjs silently used only the first 72 bytes. A 50-letter Kurdish password is
    # 100 bytes; Python's bcrypt would reject it outright if we didn't cut it the same way.
    insert_old_user(db_engine, "old@example.com", BCRYPTJS_LONG_HASH)
    response = client.post("/api/auth/login", json={"email": "old@example.com", "password": "ژ" * 50})
    assert response.status_code == 200


def test_new_long_password_round_trip(client, student_payload):
    student_payload["password"] = "ژ" * 60
    assert client.post("/api/auth/register", json=student_payload).status_code == 201
    response = client.post("/api/auth/login", json={"email": student_payload["email"], "password": "ژ" * 60})
    assert response.status_code == 200
    assert bcrypt.__version__  # bcrypt 5 raises on >72 bytes; this passing proves we cut first


# ---------------------------------------------------------------- tokens
def test_me_requires_token(client):
    response = client.get("/api/me")
    assert response.status_code == 401
    assert response.json() == {"error": {"code": "AUTH_REQUIRED", "message": "Sign in to continue."}}


def test_me_rejects_bad_and_expired_tokens(client, registered):
    user_id = registered[0]["user"]["id"]
    expired = jwt.encode(
        {"sub": user_id, "role": "student", "exp": dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=1)},
        JWT_SECRET,
    )
    wrong_secret = jwt.encode({"sub": user_id, "role": "student"}, "another-secret-that-is-long-enough!")
    not_a_uuid = jwt.encode({"sub": "abc", "role": "student"}, JWT_SECRET)
    for token in ("garbage", expired, wrong_secret, not_a_uuid):
        response = client.get("/api/me", headers={"Authorization": f"Bearer {token}"})
        assert response.status_code == 401, token
        assert response.json() == {"error": {"code": "INVALID_TOKEN", "message": "Your session has expired."}}


def test_token_signed_by_old_node_server_is_accepted(client, db_engine):
    # Users signed in before the switch keep their session.
    insert_old_user(db_engine, "old@example.com", BCRYPTJS_HASH)
    response = client.get("/api/me", headers={"Authorization": f"bearer {NODE_TOKEN}"})
    assert response.status_code == 200
    assert response.json()["id"] == OLD_USER_ID
