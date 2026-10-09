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

from app.config import database_url_from_env  # noqa: E402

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
        connection.execute(text("TRUNCATE users CASCADE"))
    client.app.state.login_limiter.reset()


@pytest.fixture(scope="session")
def universities(db_engine) -> dict[str, int]:
    with db_engine.connect() as connection:
        return dict(connection.execute(text("SELECT short_name, id FROM universities")).all())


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
