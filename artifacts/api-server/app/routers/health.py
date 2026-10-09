from fastapi import APIRouter

from ..schemas import HealthStatus

router = APIRouter(tags=["health"])


@router.get("/healthz", operation_id="healthCheck", summary="Health check")
async def health_check() -> HealthStatus:
    return HealthStatus(status="ok")
