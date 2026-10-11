"""GET /api/healthz → {"status": "ok"}. A quick "is the server alive?" check (used by Render)."""

from fastapi import APIRouter

from ..schemas import HealthStatus

router = APIRouter(tags=["health"])


# Always answers {"status": "ok"} if the server is running.
@router.get("/healthz", operation_id="healthCheck", summary="Health check")
async def health_check() -> HealthStatus:
    return HealthStatus(status="ok")
