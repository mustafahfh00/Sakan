import os
from dataclasses import dataclass
from functools import lru_cache


def _async_database_url(url: str) -> str:
    """Point SQLAlchemy at the psycopg (v3) driver, whatever scheme the URL uses."""
    for prefix in ("postgresql+psycopg://", "postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def database_url_from_env() -> str:
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise RuntimeError("DATABASE_URL must be set. Did you forget to provision a database?")
    return _async_database_url(database_url)


@dataclass(frozen=True)
class Settings:
    database_url: str
    jwt_secret: str
    log_level: str


@lru_cache
def get_settings() -> Settings:
    jwt_secret = os.environ.get("JWT_SECRET") or os.environ.get("SESSION_SECRET")
    if not jwt_secret:
        raise RuntimeError("Set JWT_SECRET or SESSION_SECRET before starting the API.")

    return Settings(
        database_url=database_url_from_env(),
        jwt_secret=jwt_secret,
        log_level=os.environ.get("LOG_LEVEL", "info").upper(),
    )
