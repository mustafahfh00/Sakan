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
from .routers import assistant, auth, health, listings, messaging, moderation, photos, places, profile, roommates

logger = logging.getLogger("sakan")
http_logger = logging.getLogger("sakan.http")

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


def create_app() -> FastAPI:
    settings = get_settings()
    logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        engine = create_engine(settings.database_url)
        app.state.session_factory = create_session_factory(engine)
        app.state.login_limiter = FixedWindowRateLimiter(limit=5, window_seconds=15 * 60)
        logger.info("Server ready")
        yield
        await engine.dispose()

    app = FastAPI(
        title="Sakan API",
        version="0.1.0",
        description="Sakan student housing API",
        lifespan=lifespan,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        redoc_url=None,
    )

    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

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

    register_error_handlers(app)
    for module in (health, auth, profile, places, listings, photos, roommates, messaging, moderation, assistant):
        app.include_router(module.router, prefix="/api")
    return app


app = create_app()
