"""Tests run against a real PostgreSQL database whose name must end in _test.

    TEST_DATABASE_URL=postgresql://sakan:sakan@localhost:5432/sakan_test pytest

The schema is rebuilt from the Alembic migrations at the start of every run.
"""

import os
from pathlib import Path

os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql://sakan:sakan@localhost:5432/sakan_test"
)
os.environ["JWT_SECRET"] = "sakan-test-secret-0123456789abcdef"

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402

from app import security  # noqa: E402
from app.config import database_url_from_env  # noqa: E402

# Production uses cost 12 (~0.25 s per hash). Tests create many users, so use the minimum.
security.BCRYPT_ROUNDS = 4

ROOT = Path(__file__).resolve().parents[1]
JWT_SECRET = os.environ["JWT_SECRET"]


@pytest.fixture(scope="session")
def db_engine():
    url = database_url_from_env()
    database_name = url.rsplit("/", 1)[-1].split("?")[0]
    if not database_name.endswith("_test"):
        pytest.exit(f"Refusing to wipe '{database_name}': the test database name must end in _test.")

    engine = create_engine(url)
    with engine.begin() as connection:
        connection.execute(text("DROP SCHEMA public CASCADE"))
        connection.execute(text("CREATE SCHEMA public"))
    command.upgrade(Config(str(ROOT / "alembic.ini")), "head")
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO universities (name_en, name_ckb, name_ar, short_name, lat, lng) VALUES "
                "('University of Sulaimani', 'زانکۆی سلێمانی', 'جامعة السليمانية', 'UoS', 35.5575, 45.3825), "
                "('American University of Iraq, Sulaimani', 'زانکۆی ئەمریکی', 'الجامعة الأمريكية', 'AUIS', 35.5585, 45.4388)"
            )
        )
        connection.execute(
            text(
                "INSERT INTO neighborhoods (name_en, name_ckb, name_ar, lat, lng) VALUES "
                "('Goizha', 'گۆیژە', 'گويژە', 35.587, 45.445), "
                "('Raparin', 'ڕاپەڕین', 'رابرين', 35.553, 45.409)"
            )
        )
    yield engine
    engine.dispose()


@pytest.fixture(scope="session")
def client(db_engine):
    from app.main import app

    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(autouse=True)
def clean_state(db_engine, client):
    with db_engine.begin() as connection:
        connection.execute(text("TRUNCATE users, conversations CASCADE"))
    client.app.state.login_limiter.reset()


def user_id(client, headers) -> str:
    return client.get("/api/me", headers=headers).json()["id"]


@pytest.fixture
def post_listing(client, neighborhoods):
    """Post a valid listing as `headers`; keyword arguments override fields."""

    def post(headers, **overrides):
        payload = {
            "type": "private_room",
            "title": "Furnished room in Goizha",
            "description": "Quiet furnished room in a shared flat near shops and transport.",
            "rentAmount": 300000,
            "bedrooms": 1,
            "bathrooms": 1,
            "furnished": "yes",
            "maxOccupants": 2,
            "neighborhoodId": neighborhoods["Goizha"],
            "addressText": "Goizha",
            "availableFrom": "2026-11-01",
            **overrides,
        }
        response = client.post("/api/listings", headers=headers, json=payload)
        assert response.status_code == 201, response.json()
        return response.json()

    return post


@pytest.fixture
def make_admin(client, make_user, db_engine):
    def make() -> dict[str, str]:
        headers = make_user("owner")
        with db_engine.begin() as connection:
            connection.execute(text("UPDATE users SET role = 'admin' WHERE id = :id"), {"id": user_id(client, headers)})
        return headers

    return make


@pytest.fixture(scope="session")
def universities(db_engine) -> dict[str, int]:
    with db_engine.connect() as connection:
        return dict(connection.execute(text("SELECT short_name, id FROM universities")).all())


@pytest.fixture(scope="session")
def neighborhoods(db_engine) -> dict[str, int]:
    with db_engine.connect() as connection:
        return dict(connection.execute(text("SELECT name_en, id FROM neighborhoods")).all())


@pytest.fixture
def make_user(client, universities):
    """Register a user and return their bearer headers."""
    counter = iter(range(1, 1000))

    def make(role: str = "owner", university: str | None = None, gender: str = "female") -> dict[str, str]:
        n = next(counter)
        payload = {
            "fullName": f"Test {role.title()} {n}",
            "email": f"{role}{n}@example.com",
            "phone": f"+964 770 200 {n:04d}",
            "password": "correct horse battery",
            "role": "student" if university else role,
            "gender": gender,
        }
        if university:
            payload["universityId"] = universities[university]
        response = client.post("/api/auth/register", json=payload)
        assert response.status_code == 201, response.json()
        return {"Authorization": f"Bearer {response.json()['accessToken']}"}

    return make


@pytest.fixture
def student_payload(universities):
    return {
        "fullName": "Ava Rahim",
        "email": "ava@example.com",
        "phone": "+964 770 123 4567",
        "password": "correct horse battery",
        "role": "student",
        "gender": "female",
        "universityId": universities["UoS"],
    }


@pytest.fixture
def registered(client, student_payload):
    """A registered student: (response json, bearer headers)."""
    body = client.post("/api/auth/register", json=student_payload).json()
    return body, {"Authorization": f"Bearer {body['accessToken']}"}
