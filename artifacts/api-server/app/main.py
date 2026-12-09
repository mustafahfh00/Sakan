"""START HERE: this is the file that creates the Sakan API server.

When you run `uvicorn app.main:app`, uvicorn imports this file and uses the
`app` object at the bottom. Everything else in the backend is plugged in here:
  - the database connection (database.py)
  - the error format (errors.py)
  - the login rate limiter (rate_limit.py)
  - all the endpoints, grouped in routers/ (auth, listings, chat, ...)
"""

import logging
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .database import create_engine, create_session_factory
from .errors import register_error_handlers
from .rate_limit import FixedWindowRateLimiter
from .routers import (
    assistant, auth, documents, health, listings, maintenance, messaging, moderation, photos, places, platform, profile,
    rental, roommates, scheduling, trust,
)

# Two loggers: "sakan" for general messages, "sakan.http" for one line per request.
logger = logging.getLogger("sakan")
http_logger = logging.getLogger("sakan.http")

# Security headers added to EVERY response. They tell the browser to be strict,
# e.g. "don't guess file types" (nosniff) and "don't show this page inside another site" (frame).
# Same defaults the Express server got from helmet.
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "no-referrer",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-DNS-Prefetch-Control": "off",
    "X-Permitted-Cross-Domain-Policies": "none",
    "Origin-Agent-Cluster": "?1",
}


# Builds and returns the whole FastAPI application.
def create_app() -> FastAPI:
    # Read DATABASE_URL, JWT_SECRET and LOG_LEVEL from the environment (config.py).
    settings = get_settings()
    logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    # "lifespan" = code that runs once when the server STARTS (before yield)
    # and once when it STOPS (after yield).
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # Start: open the pool of database connections...
        engine = create_engine(settings.database_url)
        app.state.session_factory = create_session_factory(engine)
        # ...and create the login limiter: max 5 login attempts per IP every 15 minutes.
        app.state.login_limiter = FixedWindowRateLimiter(limit=5, window_seconds=15 * 60)
        logger.info("Server ready")
        yield
        # Stop: close all database connections cleanly.
        await engine.dispose()

    app = FastAPI(
        title="Sakan API",
        version="0.1.0",
        description="Sakan student housing API",
        lifespan=lifespan,
        docs_url="/api/docs",  # interactive API documentation (Swagger) — nice to show in the demo
        openapi_url="/api/openapi.json",
        redoc_url=None,
    )

    # CORS: allow the app (running on another address, e.g. localhost:8081) to call this API.
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

    # Middleware = code that wraps EVERY request. This one:
    #   1) lets the request go through to its endpoint (call_next),
    #   2) adds the security headers to the answer,
    #   3) writes one log line, e.g. "GET /api/listings -> 200 (12 ms)".
    @app.middleware("http")
    async def log_and_secure(request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
        started = time.perf_counter()
        response = await call_next(request)
        for name, value in SECURITY_HEADERS.items():
            response.headers.setdefault(name, value)  # a route may override one (e.g. photos)
        # Path only: query strings and headers (tokens) never reach the logs.
        http_logger.info(
            "%s %s -> %s (%.0f ms)",
            request.method,
            request.url.path,
            response.status_code,
            (time.perf_counter() - started) * 1000,
        )
        return response

    # Make every error come back as {"error": {"code", "message"}} (see errors.py).
    register_error_handlers(app)
    # Plug in every group of endpoints. All of them start with /api, e.g. /api/listings.
    for module in (health, auth, profile, places, listings, photos, roommates, messaging, moderation, assistant, rental, scheduling, platform, trust, maintenance, documents):
        app.include_router(module.router, prefix="/api")
    return app


# The object uvicorn runs: `uvicorn app.main:app`.
app = create_app()
