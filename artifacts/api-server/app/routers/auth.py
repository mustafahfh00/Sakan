"""Accounts: register and login.

    POST /api/auth/register → create an account, answer with a login token
    POST /api/auth/login    → check email + password, answer with a login token

HOW TO READ AN ENDPOINT (same in every router file):
    @router.post("/login", ...)          → the address and method (POST /api/auth/login)
    async def login(body: LoginRequest,  → the JSON the app sends, already checked by schemas.py
                    session: SessionDep) → a database session (dependencies.py)
        -> AuthResponse                  → the shape of the answer (schemas.py)
"""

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
# All endpoints in this file start with /auth (and main.py adds /api in front).
router = APIRouter(prefix="/auth", tags=["auth"])

EMAIL_IN_USE = ApiError(409, "EMAIL_IN_USE", "An account with this email already exists.")


# REGISTER: create a new student or owner account.
@router.post(
    "/register",
    operation_id="register",
    summary="Register a student or property owner",
    status_code=201,
    responses=error_responses(400, 409),
)
async def register(body: RegisterRequest, session: SessionDep) -> AuthResponse:
    # 1) The email must not be used already.
    if await session.scalar(select(User.id).where(User.email == body.email)):
        raise EMAIL_IN_USE

    # 2) Students must pick a real university (owners don't need one).
    university_id = None
    if body.role == "student":
        university_id = body.universityId
        if not university_id:
            raise ApiError(400, "UNIVERSITY_REQUIRED", "Choose your university.")
        if not await university_exists(session, university_id):
            raise ApiError(400, "INVALID_UNIVERSITY", "Choose a listed university.")

    # 3) Create the user. The password is HASHED before saving (security.py).
    user = User(
        id=uuid.uuid4(),
        full_name=body.fullName,
        email=body.email,
        phone=body.phone,
        password_hash=await hash_password(body.password),
        role=body.role,
        gender=body.gender,
        university_id=university_id,
        phone_visible=False,  # phone is private by default
        language="en",
    )
    session.add(user)
    try:
        await session.commit()  # save to the database
    except IntegrityError:
        # Two sign-ups with the same email at the same moment: the unique index decides.
        await session.rollback()
        raise EMAIL_IN_USE

    # 4) Load the full profile to send back.
    profile = await load_profile(session, user.id)
    if profile is None:
        raise ApiError(
            500, "PROFILE_LOAD_FAILED", "Your account was created, but the profile could not be loaded."
        )

    # 5) Answer with a login token, so the user is logged in straight away.
    logger.info("Account registered", extra={"user_id": str(user.id), "role": user.role})
    return AuthResponse(accessToken=create_access_token(user.id, user.role, get_settings().jwt_secret), user=profile)


# LOGIN: check email + password.
# The rate limiter (max 5 tries / 15 min per IP) is switched OFF for now: to turn it back on,
# uncomment the `dependencies` line below (and the skip on test_login_rate_limit).
@router.post(
    "/login",
    operation_id="login",
    summary="Log in with email and password",
    # dependencies=[Depends(limit_login_attempts)],  # login rate limiter, disabled for now
    responses=error_responses(400, 401, 403, 429),
)
async def login(body: LoginRequest, session: SessionDep) -> AuthResponse:
    # Find the user by email.
    row = (
        await session.execute(
            select(User.id, User.role, User.password_hash, User.is_banned).where(User.email == body.email)
        )
    ).one_or_none()

    # Unknown email or wrong password → the SAME message, so attackers can't tell which one was wrong.
    if row is None:
        await burn_password_check(body.password)
        raise ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.")
    if not await verify_password(body.password, row.password_hash):
        raise ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.")
    # Banned by an admin → can't log in.
    if row.is_banned:
        raise ApiError(403, "ACCOUNT_BANNED", "This account has been restricted.")

    profile = await load_profile(session, row.id)
    if profile is None:
        raise ApiError(404, "PROFILE_NOT_FOUND", "This account could not be found.")

    # Success: answer with a new login token (valid 7 days) + the profile.
    logger.info("Account signed in", extra={"user_id": str(row.id)})
    return AuthResponse(accessToken=create_access_token(row.id, row.role, get_settings().jwt_secret), user=profile)
