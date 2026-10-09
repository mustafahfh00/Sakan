import uuid
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from .config import get_settings
from .database import get_session
from .errors import ApiError
from .security import read_access_token

SessionDep = Annotated[AsyncSession, Depends(get_session)]

_bearer = HTTPBearer(auto_error=False, bearerFormat="JWT")


async def require_auth(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> uuid.UUID:
    """The signed-in user's id, or a 401 if the token is missing, invalid or expired."""
    if credentials is None or not credentials.credentials:
        raise ApiError(401, "AUTH_REQUIRED", "Sign in to continue.")
    user_id = read_access_token(credentials.credentials, get_settings().jwt_secret)
    if user_id is None:
        raise ApiError(401, "INVALID_TOKEN", "Your session has expired.")
    return user_id


CurrentUserId = Annotated[uuid.UUID, Depends(require_auth)]
