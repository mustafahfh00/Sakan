"""Every error the API returns has the same shape: {"error": {"code", "message"}}.

The mobile app reads error.message and shows it to the user (utils/errors.ts).
"""

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("sakan")

FIELD_LABELS = {
    "fullName": "Full name",
    "email": "Email",
    "phone": "Phone number",
    "password": "Password",
    "role": "Account type",
    "gender": "Gender",
    "universityId": "University",
    "phoneVisible": "Phone visibility",
    "bio": "Bio",
    "language": "Language",
    # listings
    "type": "Listing type",
    "title": "Title",
    "description": "Description",
    "rentAmount": "Rent",
    "currency": "Currency",
    "billsIncluded": "Bills included",
    "deposit": "Deposit",
    "bedrooms": "Bedrooms",
    "bathrooms": "Bathrooms",
    "floor": "Floor",
    "furnished": "Furnished",
    "maxOccupants": "Maximum occupants",
    "genderPreference": "Gender preference",
    "neighborhoodId": "Neighborhood",
    "addressText": "Address",
    "lat": "Latitude",
    "lng": "Longitude",
    "amenities": "Amenities",
    "availableFrom": "Available from",
    "photos": "Photos",
    "status": "Status",
    # search
    "minRent": "Minimum rent",
    "maxRent": "Maximum rent",
    "minBedrooms": "Minimum bedrooms",
    "forGender": "Gender",
    "maxDistanceKm": "Distance",
    "availableBy": "Available by",
    "sort": "Sort",
    "limit": "Page size",
    "offset": "Page offset",
    "q": "Search",
    "file": "Photo",
}


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, headers: dict[str, str] | None = None):
        self.status = status
        self.code = code
        self.message = message
        self.headers = headers


def error_response(status: int, code: str, message: str, headers: dict[str, str] | None = None) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status, headers=headers)


def error_responses(*statuses: int) -> dict[int | str, dict[str, Any]]:
    """OpenAPI docs entry for routes that can return these error statuses."""
    from .schemas import ErrorEnvelope

    return {status: {"model": ErrorEnvelope} for status in statuses}


def validation_message(error: dict[str, Any]) -> str:
    """Turn the first Pydantic error into one sentence a user can act on."""
    kind = error.get("type", "")
    loc = [part for part in error.get("loc", ()) if part not in ("body", "query", "path")]
    # For list items (e.g. photos[2]) name the list, not the index.
    names = [part for part in loc if isinstance(part, str)]
    field = names[-1] if names else ""
    label = FIELD_LABELS.get(field, field or "Request")
    ctx = error.get("ctx") or {}

    if kind == "value_error" and "error" in ctx:
        return str(ctx["error"])
    if kind == "json_invalid":
        return "Request body must be valid JSON."
    if kind == "missing":
        return "Request body is required." if not field else f"{label} is required."
    if kind == "extra_forbidden":
        return f"Unrecognized field: {field}."
    if kind == "string_too_short":
        return f"{label} must be at least {ctx.get('min_length')} characters."
    if kind == "string_too_long":
        return f"{label} must be at most {ctx.get('max_length')} characters."
    if kind == "literal_error":
        return f"{label} must be one of: {ctx.get('expected')}."
    if kind == "greater_than":
        return f"{label} must be more than {ctx.get('gt')}."
    if kind == "greater_than_equal":
        return f"{label} must be at least {ctx.get('ge')}."
    if kind in ("less_than_equal", "less_than"):
        return f"{label} must be at most {ctx.get('le', ctx.get('lt'))}."
    if kind == "too_long":
        return f"{label} can have at most {ctx.get('max_length')} items."
    if kind.startswith("date_"):
        return f"{label} must be a date like 2026-11-01."
    return f"{label} has an invalid value."


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError) -> JSONResponse:
        return error_response(exc.status, exc.code, exc.message, exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        errors = exc.errors()
        message = validation_message(errors[0]) if errors else "Check your details."
        return error_response(400, "VALIDATION_ERROR", message)

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        # Unknown routes and wrong methods both answer 404, like the old Express router.
        if exc.status_code in (404, 405):
            return error_response(404, "NOT_FOUND", "This API route does not exist.")
        return error_response(exc.status_code, "HTTP_ERROR", str(exc.detail))

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled API error on %s %s", request.method, request.url.path)
        return error_response(500, "INTERNAL_ERROR", "Something went wrong. Please try again.")
