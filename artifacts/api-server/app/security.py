import datetime as dt
import uuid
from functools import cache

import bcrypt
import jwt
from starlette.concurrency import run_in_threadpool

BCRYPT_ROUNDS = 12
TOKEN_LIFETIME = dt.timedelta(days=7)
JWT_ALGORITHM = "HS256"


def _password_bytes(password: str) -> bytes:
    # bcrypt only uses the first 72 bytes. The old Node server (bcryptjs) cut longer
    # passwords silently; newer Python bcrypt raises instead. Cutting here keeps
    # existing hashes valid, e.g. long Kurdish/Arabic passwords (2 bytes per letter).
    return password.encode("utf-8")[:72]


def _hash_sync(password: str, rounds: int) -> str:
    return bcrypt.hashpw(_password_bytes(password), bcrypt.gensalt(rounds)).decode()


def _verify_sync(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(_password_bytes(password), password_hash.encode())
    except ValueError:
        return False


@cache
def _dummy_hash() -> str:
    return _hash_sync("sakan-timing-equalizer", BCRYPT_ROUNDS)


# bcrypt is deliberately slow (~0.25 s); run it in a worker thread so one sign-in
# does not block every other request on the event loop.
async def hash_password(password: str, rounds: int | None = None) -> str:
    return await run_in_threadpool(_hash_sync, password, rounds or BCRYPT_ROUNDS)


async def verify_password(password: str, password_hash: str) -> bool:
    return await run_in_threadpool(_verify_sync, password, password_hash)


async def burn_password_check(password: str) -> None:
    """Spend the same time as a real check, so response time doesn't reveal unknown emails."""
    await run_in_threadpool(lambda: _verify_sync(password, _dummy_hash()))


def create_access_token(user_id: uuid.UUID, role: str, secret: str) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    payload = {"role": role, "sub": str(user_id), "iat": now, "exp": now + TOKEN_LIFETIME}
    return jwt.encode(payload, secret, algorithm=JWT_ALGORITHM)


def read_access_token(token: str, secret: str) -> uuid.UUID | None:
    """Return the user id from a valid token, or None if it is invalid or expired."""
    try:
        payload = jwt.decode(token, secret, algorithms=[JWT_ALGORITHM])
        return uuid.UUID(payload["sub"])
    except (jwt.InvalidTokenError, KeyError, TypeError, ValueError):
        return None
