import logging
import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from ..config import get_settings
from ..dependencies import SessionDep
from ..errors import ApiError, error_responses
from ..models import User
from ..profiles import load_profile, university_exists
from ..rate_limit import limit_login_attempts
from ..schemas import AuthResponse, LoginRequest, RegisterRequest
from ..security import burn_password_check, create_access_token, hash_password, verify_password

logger = logging.getLogger("sakan")
router = APIRouter(prefix="/auth", tags=["auth"])

EMAIL_IN_USE = ApiError(409, "EMAIL_IN_USE", "An account with this email already exists.")


@router.post(
    "/register",
    operation_id="register",
    summary="Register a student or property owner",
    status_code=201,
    responses=error_responses(400, 409),
)
async def register(body: RegisterRequest, session: SessionDep) -> AuthResponse:
    if await session.scalar(select(User.id).where(User.email == body.email)):
        raise EMAIL_IN_USE

    university_id = None
    if body.role == "student":
        university_id = body.universityId
        if not university_id:
            raise ApiError(400, "UNIVERSITY_REQUIRED", "Choose your university.")
        if not await university_exists(session, university_id):
            raise ApiError(400, "INVALID_UNIVERSITY", "Choose a listed university.")

    user = User(
        id=uuid.uuid4(),
        full_name=body.fullName,
        email=body.email,
        phone=body.phone,
        password_hash=await hash_password(body.password),
        role=body.role,
        gender=body.gender,
        university_id=university_id,
        phone_visible=False,
        language="en",
    )
    session.add(user)
    try:
        await session.commit()
    except IntegrityError:
        # Two sign-ups with the same email at the same moment: the unique index decides.
        await session.rollback()
        raise EMAIL_IN_USE

    profile = await load_profile(session, user.id)
    if profile is None:
        raise ApiError(
            500, "PROFILE_LOAD_FAILED", "Your account was created, but the profile could not be loaded."
        )

    logger.info("Account registered", extra={"user_id": str(user.id), "role": user.role})
    return AuthResponse(accessToken=create_access_token(user.id, user.role, get_settings().jwt_secret), user=profile)


@router.post(
    "/login",
    operation_id="login",
    summary="Log in with email and password",
    dependencies=[Depends(limit_login_attempts)],
    responses=error_responses(400, 401, 403, 429),
)
async def login(body: LoginRequest, session: SessionDep) -> AuthResponse:
    row = (
        await session.execute(
            select(User.id, User.role, User.password_hash, User.is_banned).where(User.email == body.email)
        )
    ).one_or_none()

    if row is None:
        await burn_password_check(body.password)
        raise ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.")
    if not await verify_password(body.password, row.password_hash):
        raise ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.")
    if row.is_banned:
        raise ApiError(403, "ACCOUNT_BANNED", "This account has been restricted.")

    profile = await load_profile(session, row.id)
    if profile is None:
        raise ApiError(404, "PROFILE_NOT_FOUND", "This account could not be found.")

    logger.info("Account signed in", extra={"user_id": str(row.id)})
    return AuthResponse(accessToken=create_access_token(row.id, row.role, get_settings().jwt_secret), user=profile)
