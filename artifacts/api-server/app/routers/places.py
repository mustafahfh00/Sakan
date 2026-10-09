from fastapi import APIRouter
from sqlalchemy import select

from ..dependencies import SessionDep
from ..models import University as UniversityRow
from ..schemas import University

router = APIRouter(tags=["places"])

_UNIVERSITIES_QUERY = select(
    UniversityRow.id,
    UniversityRow.name_en.label("nameEn"),
    UniversityRow.name_ckb.label("nameCkb"),
    UniversityRow.name_ar.label("nameAr"),
    UniversityRow.short_name.label("shortName"),
    UniversityRow.lat,
    UniversityRow.lng,
).order_by(UniversityRow.name_en)


@router.get("/universities", operation_id="getUniversities", summary="List universities for account registration")
async def get_universities(session: SessionDep) -> list[University]:
    rows = (await session.execute(_UNIVERSITIES_QUERY)).mappings().all()
    return [University.model_validate(dict(row)) for row in rows]
