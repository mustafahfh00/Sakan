"""Settings: reads the server's configuration from environment variables.

Environment variables are values you set in the terminal before starting the server, e.g.
    export DATABASE_URL=postgresql://sakan:sakan@localhost:5432/sakan_dev
    export JWT_SECRET=some-long-secret
Keeping them outside the code means secrets never get uploaded to GitHub.
"""

import os
from dataclasses import dataclass
from functools import lru_cache


# Makes sure the database address uses the "psycopg" driver (the library that talks to PostgreSQL).
# e.g. "postgres://..." becomes "postgresql+psycopg://...".
def _async_database_url(url: str) -> str:
    """Point SQLAlchemy at the psycopg (v3) driver, whatever scheme the URL uses."""
    for prefix in ("postgresql+psycopg://", "postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


# Reads DATABASE_URL. The server refuses to start without it.
def database_url_from_env() -> str:
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise RuntimeError("DATABASE_URL must be set. Did you forget to provision a database?")
    return _async_database_url(database_url)


# A simple read-only box holding the three settings.
@dataclass(frozen=True)
class Settings:
    database_url: str  # where the PostgreSQL database is
    jwt_secret: str  # secret key used to sign login tokens (security.py)
    log_level: str  # how much to log: INFO, DEBUG, ...


# Builds the Settings once; @lru_cache remembers the result so later calls are instant.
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
