"""Photos: upload and view listing photos.

    POST /api/photos      → upload one image (JPEG/PNG/WebP, max 5 MB) → answers its address
    GET  /api/photos/{id} → the image itself

The app uploads each photo first, gets back "/api/photos/<id>", and then sends those
addresses when it creates or edits a listing. The image bytes are stored in PostgreSQL.
"""

import hashlib
import uuid
from typing import Annotated

from fastapi import APIRouter, File, Response, UploadFile
from sqlalchemy import insert, select

from ..dependencies import CurrentUserId, SessionDep
from ..errors import ApiError, error_responses
from ..models import UploadedPhoto
from ..profiles import active_user
from ..schemas import PhotoUploadResult

router = APIRouter(tags=["photos"])

MAX_PHOTO_BYTES = 5 * 1024 * 1024  # 5 MB


# Security: checks the file's first bytes ("magic numbers") to know if it is REALLY an image,
# instead of trusting the file name (someone could rename a virus to photo.jpg).
def sniff_image_type(data: bytes) -> str | None:
    """Trust the file's first bytes, not the name or Content-Type the client sent."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


# UPLOAD A PHOTO (must be logged in and not banned).
@router.post(
    "/photos",
    operation_id="uploadPhoto",
    summary="Upload a listing photo",
    status_code=201,
    responses=error_responses(400, 401, 403, 413),
)
async def upload_photo(
    file: Annotated[UploadFile, File(description="JPEG, PNG or WebP, up to 5 MB")],
    user_id: CurrentUserId,
    session: SessionDep,
) -> PhotoUploadResult:
    viewer = await active_user(session, user_id)
    # Read at most 5 MB + 1 byte: if there is more, it's too big.
    data = await file.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise ApiError(413, "PHOTO_TOO_LARGE", "Photos must be 5 MB or smaller.")
    content_type = sniff_image_type(data)
    if content_type is None:
        raise ApiError(400, "UNSUPPORTED_PHOTO", "Use a JPEG, PNG or WebP image.")

    # Save the image in the uploaded_photos table, remembering who uploaded it.
    photo_id = uuid.uuid4()
    await session.execute(
        insert(UploadedPhoto).values(
            id=photo_id, owner_id=viewer.id, content_type=content_type, size_bytes=len(data), data=data,
            content_hash=hashlib.sha256(data).hexdigest(),
        )
    )
    await session.commit()
    return PhotoUploadResult(url=f"/api/photos/{photo_id}")


# VIEW A PHOTO: sends the image bytes back, so the app can show it.
@router.get(
    "/photos/{photoId}",
    operation_id="getPhoto",
    summary="Download an uploaded photo",
    response_class=Response,
    responses={200: {"content": {"image/*": {}}}, **error_responses(404)},
)
async def get_photo(photoId: uuid.UUID, session: SessionDep) -> Response:
    # Public on purpose: <Image> can't send a token, and the id is unguessable.
    row = (
        await session.execute(select(UploadedPhoto.content_type, UploadedPhoto.data).where(UploadedPhoto.id == photoId))
    ).one_or_none()
    if row is None:
        raise ApiError(404, "PHOTO_NOT_FOUND", "This photo does not exist.")
    return Response(
        content=bytes(row.data),
        media_type=row.content_type,
        headers={
            # Let the phone/browser keep a copy for a year (a photo id never changes).
            "Cache-Control": "public, max-age=31536000, immutable",  # ids never change content
            "Cross-Origin-Resource-Policy": "cross-origin",
        },
    )
