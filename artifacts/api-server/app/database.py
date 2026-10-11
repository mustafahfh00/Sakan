"""Database connection: how the server talks to PostgreSQL.

- The ENGINE is a pool of open connections to the database (reused, so it's fast).
- A SESSION is one "conversation" with the database; each API request gets its own.
"""

from collections.abc import AsyncIterator

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine


# Creates the connection pool. Called once when the server starts (main.py → lifespan).
def create_engine(database_url: str) -> AsyncEngine:
    return create_async_engine(
        database_url,
        pool_size=10,  # keep up to 10 connections open
        max_overflow=5,  # allow 5 extra connections when busy
        pool_timeout=10,  # wait max 10 s for a free connection
        pool_pre_ping=True,  # check a connection still works before using it
        pool_recycle=1800,  # replace connections older than 30 minutes
    )


# Creates the "session maker": a factory that produces a new session when asked.
def create_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


# Gives an endpoint its own database session, and closes it automatically when the request ends.
# Endpoints get it by asking for `session: SessionDep` (see dependencies.py).
async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """One session per request; the engine lives on app.state (created in the lifespan)."""
    async with request.app.state.session_factory() as session:
        yield session
