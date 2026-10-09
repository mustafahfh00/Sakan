import time

from fastapi import Request

from .errors import ApiError


class FixedWindowRateLimiter:
    """In-memory limiter: at most `limit` requests per key in each window.

    Counts live in this process only, so with several server instances each one
    has its own count. Swap for Redis if that ever matters.
    """

    def __init__(self, limit: int, window_seconds: float):
        self.limit = limit
        self.window = window_seconds
        self._hits: dict[str, tuple[float, int]] = {}

    def hit(self, key: str) -> float | None:
        """Record a request. Returns None if allowed, or seconds to wait if blocked."""
        now = time.monotonic()
        if len(self._hits) > 10_000:
            self._hits = {k: v for k, v in self._hits.items() if now - v[0] < self.window}
        started, count = self._hits.get(key, (now, 0))
        if now - started >= self.window:
            started, count = now, 0
        count += 1
        self._hits[key] = (started, count)
        if count > self.limit:
            return self.window - (now - started)
        return None

    def reset(self) -> None:
        self._hits.clear()


def client_ip(request: Request) -> str:
    # Behind exactly one proxy (Replit), the real client is the last address the proxy
    # appended to X-Forwarded-For. Same rule as Express's `trust proxy = 1`.
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[-1].strip()
    return request.client.host if request.client else "unknown"


async def limit_login_attempts(request: Request) -> None:
    retry_after = request.app.state.login_limiter.hit(client_ip(request))
    if retry_after is not None:
        raise ApiError(
            429,
            "RATE_LIMITED",
            "Too many sign-in attempts. Try again in 15 minutes.",
            headers={"Retry-After": str(int(retry_after) + 1)},
        )
