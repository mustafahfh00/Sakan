"""Private documents: verification ID photos and maintenance photos.

    POST /api/documents?purpose=verification|maintenance   upload one image (JPEG/PNG/WebP, max 5 MB)
    GET  /api/documents/{id}                                the image, ONLY for the uploader, an admin, or (for a
                                                            maintenance photo) the owner of that home

Unlike listing photos these are never public: every request needs a login token and a permission check.
"""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, File, Query, Response, UploadFile
from sqlalchemy import select

from .. import models as m
from ..dependencies import CurrentUserId, SessionDep
from ..errors import ApiError, error_responses
from ..profiles import active_user
from ..schemas import PhotoUploadResult
from .photos import MAX_PHOTO_BYTES, sniff_image_type

router = APIRouter(tags=["documents"])


@router.post("/documents", operation_id="uploadDocument", summary="Upload a private document photo", status_code=201,
             responses=error_responses(400, 401, 403, 413))
async def upload_document(
    file: Annotated[UploadFile, File(description="JPEG, PNG or WebP, up to 5 MB")],
    purpose: Annotated[Literal["verification", "maintenance"], Query()],
    user_id: CurrentUserId,
    session: SessionDep,
) -> PhotoUploadResult:
    viewer = await active_user(session, user_id)
    data = await file.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise ApiError(413, "PHOTO_TOO_LARGE", "Files must be 5 MB or smaller.")
    content_type = sniff_image_type(data)
    if content_type is None:
        raise ApiError(400, "UNSUPPORTED_PHOTO", "Use a JPEG, PNG or WebP image.")
    doc_id = uuid.uuid4()
    session.add(m.PrivateDocument(id=doc_id, owner_id=viewer.id, purpose=purpose, content_type=content_type,
                                  size_bytes=len(data), data=data))
    await session.commit()
    return PhotoUploadResult(url=f"/api/documents/{doc_id}")


@router.get("/documents/{documentId}", operation_id="getDocument", summary="Download a private document (permission checked)",
            response_class=Response, responses={200: {"content": {"image/*": {}}}, **error_responses(401, 404)})
async def get_document(documentId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Response:
    viewer = await active_user(session, user_id)
    doc = await session.get(m.PrivateDocument, documentId)
    allowed = doc is not None and (doc.owner_id == viewer.id or viewer.role == "admin")
    if doc is not None and not allowed and doc.purpose == "maintenance":
        allowed = await session.scalar(select(m.MaintenanceRequest.id).where(
            m.MaintenanceRequest.photo_url == f"/api/documents/{documentId}", m.MaintenanceRequest.owner_id == viewer.id)) is not None
    if doc is None or not allowed:
        raise ApiError(404, "NOT_FOUND", "We couldn't find that.")
    return Response(content=bytes(doc.data), media_type=doc.content_type,
                    headers={"Cache-Control": "private, no-store", "Cross-Origin-Resource-Policy": "same-site"})
