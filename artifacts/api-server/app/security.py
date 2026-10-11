"""Security: password hashing (bcrypt) and login tokens (JWT).

PASSWORDS are never stored as plain text. We store a "hash": a scrambled version
that can't be turned back into the password. At login we hash what the user typed
and compare the two hashes.

LOGIN TOKENS (JWT) are like a signed ticket: "user X with role Y, valid until date Z".
The server signs it with JWT_SECRET, so nobody can fake or change it.
The app sends this token with every request to prove who the user is.
"""

import datetime as dt
import uuid
from functools import cache

import bcrypt
import jwt
from starlette.concurrency import run_in_threadpool

BCRYPT_ROUNDS = 12  # how slow hashing is on purpose (slower = harder to guess passwords)
TOKEN_LIFETIME = dt.timedelta(days=7)  # a login lasts 7 days
JWT_ALGORITHM = "HS256"  # the signing method for tokens


# Turns the password into bytes for bcrypt (bcrypt only reads the first 72 bytes).
def _password_bytes(password: str) -> bytes:
    # bcrypt only uses the first 72 bytes. The old Node server (bcryptjs) cut longer
    # passwords silently; newer Python bcrypt raises instead. Cutting here keeps
    # existing hashes valid, e.g. long Kurdish/Arabic passwords (2 bytes per letter).
    return password.encode("utf-8")[:72]


# Makes a hash from a password (the slow part).
def _hash_sync(password: str, rounds: int) -> str:
    return bcrypt.hashpw(_password_bytes(password), bcrypt.gensalt(rounds)).decode()


# Checks a typed password against the stored hash → True if it matches.
def _verify_sync(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(_password_bytes(password), password_hash.encode())
    except ValueError:
        return False


# A fake hash used when the email doesn't exist (see burn_password_check below).
@cache
def _dummy_hash() -> str:
    return _hash_sync("sakan-timing-equalizer", BCRYPT_ROUNDS)


# bcrypt is deliberately slow (~0.25 s); run it in a worker thread so one sign-in
# does not block every other request on the event loop.
# Used at registration: password → hash to store in the database.
async def hash_password(password: str, rounds: int | None = None) -> str:
    return await run_in_threadpool(_hash_sync, password, rounds or BCRYPT_ROUNDS)


# Used at login: does the typed password match the stored hash?
async def verify_password(password: str, password_hash: str) -> bool:
    return await run_in_threadpool(_verify_sync, password, password_hash)


# Used at login when the email is unknown: waste the same time as a real check,
# so an attacker can't tell "wrong email" from "wrong password" by timing the answer.
async def burn_password_check(password: str) -> None:
    """Spend the same time as a real check, so response time doesn't reveal unknown emails."""
    await run_in_threadpool(lambda: _verify_sync(password, _dummy_hash()))


# Creates a login token after a successful login/registration.
# "sub" = the user's id, "exp" = expiry date (7 days from now).
def create_access_token(user_id: uuid.UUID, role: str, secret: str) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    payload = {"role": role, "sub": str(user_id), "iat": now, "exp": now + TOKEN_LIFETIME}
    return jwt.encode(payload, secret, algorithm=JWT_ALGORITHM)


# Reads a token sent by the app. Returns the user id, or None if fake/changed/expired.
def read_access_token(token: str, secret: str) -> uuid.UUID | None:
    """Return the user id from a valid token, or None if it is invalid or expired."""
    try:
        payload = jwt.decode(token, secret, algorithms=[JWT_ALGORITHM])
        return uuid.UUID(payload["sub"])
    except (jwt.InvalidTokenError, KeyError, TypeError, ValueError):
        return None
