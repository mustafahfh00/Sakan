from fastapi import APIRouter
from sqlalchemy import select

from ..dependencies import SessionDep
from ..models import Neighborhood as NeighborhoodRow
from ..models import University as UniversityRow
from ..schemas import Neighborhood, University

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


_NEIGHBORHOODS_QUERY = select(
    NeighborhoodRow.id,
    NeighborhoodRow.name_en.label("nameEn"),
    NeighborhoodRow.name_ckb.label("nameCkb"),
    NeighborhoodRow.name_ar.label("nameAr"),
    NeighborhoodRow.lat,
    NeighborhoodRow.lng,
).order_by(NeighborhoodRow.name_en)


@router.get("/neighborhoods", operation_id="getNeighborhoods", summary="List Sulaimani neighborhoods")
async def get_neighborhoods(session: SessionDep) -> list[Neighborhood]:
    rows = (await session.execute(_NEIGHBORHOODS_QUERY)).mappings().all()
    return [Neighborhood.model_validate(dict(row)) for row in rows]
