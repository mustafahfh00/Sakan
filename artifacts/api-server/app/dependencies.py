"""Dependencies: small helpers FastAPI runs BEFORE an endpoint, and passes in as parameters.

An endpoint written like
    async def get_me(user_id: CurrentUserId, session: SessionDep): ...
automatically gets:
  - user_id → the logged-in user (or the request is rejected with 401)
  - session → a database session (database.py)
"""

import uuid
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from .config import get_settings
from .database import get_session
from .errors import ApiError
from .security import read_access_token

# Shortcut type: "give me a database session".
SessionDep = Annotated[AsyncSession, Depends(get_session)]

# Reads the "Authorization: Bearer <token>" header from the request.
_bearer = HTTPBearer(auto_error=False, bearerFormat="JWT")


# The login check used by every protected endpoint.
# No token → 401 "Sign in to continue". Bad or expired token → 401 "Your session has expired".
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


# Shortcut type: "give me the id of the logged-in user" (runs require_auth first).
CurrentUserId = Annotated[uuid.UUID, Depends(require_auth)]


# The login check for PUBLIC endpoints that guests may also use (browsing listings).
# No token → None (a guest). A token that is present but bad or expired is still a 401,
# so the app notices the expired session instead of silently treating the user as a guest.
async def optional_auth(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> uuid.UUID | None:
    """The signed-in user's id, or None for a guest; a 401 if a token is sent but invalid."""
    if credentials is None or not credentials.credentials:
        return None
    return await require_auth(credentials)


# Shortcut type: "the logged-in user's id, or None for a guest".
OptionalUserId = Annotated[uuid.UUID | None, Depends(optional_auth)]
