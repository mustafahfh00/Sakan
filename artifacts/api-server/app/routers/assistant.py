"""AI assistant endpoint: POST /api/assistant/search.

Steps:
  1) Collect context: the student's gender + university, the list of universities and neighborhoods.
  2) Turn the sentence into filters (app/assistant.py → OpenAI or the rule parser).
  3) Run the NORMAL listing search with those filters (app/listings.py → search).
  4) Nothing found? Drop filters one by one (RELAX_ORDER) and search again.
  5) Write a reply sentence, log the question (ai_queries table), and answer.
"""

from fastapi import APIRouter
from pydantic import ValidationError
from sqlalchemy import select

from .. import listings
from .. import models as m
from ..assistant import RELAX_ORDER, Context, Place, extract
from ..dependencies import CurrentUserId, SessionDep
from ..errors import error_responses
from ..profiles import active_user
from ..schemas import AssistantFilters, AssistantQuery, AssistantReply, ListingSearchParams

router = APIRouter(tags=["assistant"])

# How each filter is named in the reply sentence ("so I relaxed the distance limit").
FILTER_NAMES = {
    "maxDistanceKm": "the distance limit",
    "neighborhoodId": "the neighborhood",
    "furnished": "furnishing",
    "minBedrooms": "the number of bedrooms",
    "minOccupants": "the number of people",
    "type": "the type of place",
    "minRent": "the minimum rent",
}
TYPE_NAMES = {"apartment": "apartments", "private_room": "private rooms", "shared_room": "shared rooms"}
# How students actually refer to each university.
NICKNAMES = {
    "AUIS": ("american university",),
    "UoS": ("sulaimani university", "university of sulaimani", "sulaimaniya university"),
    "SPU": ("polytechnic", "sulaimani polytechnic"),
    "KUST": ("komar",),
    "UHD": ("human development",),
    "Cihan": ("cihan university",),
}


# Converts the assistant's filters into normal search parameters (max 10 results).
# If a value is invalid, it is dropped instead of failing the whole request.
def _search_params(filters: AssistantFilters) -> ListingSearchParams:
    """Build search params, dropping any extracted value the search would reject."""
    values = {**filters.model_dump(exclude_none=True), "limit": 10}
    for _ in range(len(values)):
        try:
            return ListingSearchParams.model_validate(values)
        except ValidationError as error:
            for issue in error.errors():
                field = issue["loc"][0] if issue["loc"] else None
                if field in values:
                    values.pop(field)
                else:  # a cross-field rule: drop what it's about
                    for name in ("minRent", "maxDistanceKm", "sort"):
                        values.pop(name, None)
    return ListingSearchParams(limit=10)


# Turns the filters back into words for the reply, e.g.
# "private rooms, furnished, up to $400, within 3 km of AUIS, open to women".
def _describe(f: AssistantFilters, ctx: Context) -> str:
    parts = [TYPE_NAMES[f.type] if f.type else "places"]
    if f.furnished == "yes":
        parts.append("furnished")
    elif f.furnished == "no":
        parts.append("unfurnished")
    money = lambda v: f"${v:,}" if f.currency == "USD" else f"{v:,} IQD"  # noqa: E731
    if f.minRent and f.maxRent:
        parts.append(f"between {money(f.minRent)} and {money(f.maxRent)}")
    elif f.maxRent:
        parts.append(f"up to {money(f.maxRent)}")
    elif f.minRent:
        parts.append(f"from {money(f.minRent)}")
    if f.minBedrooms:
        parts.append(f"with {f.minBedrooms}+ bedroom{'s' if f.minBedrooms > 1 else ''}")
    if f.minOccupants:
        parts.append(f"for {f.minOccupants}+ people")
    if f.neighborhoodId:
        parts.append("in " + next((n.name for n in ctx.neighborhoods if n.id == f.neighborhoodId), "that area"))
    if f.universityId and f.maxDistanceKm:
        uni = next((u.name for u in ctx.universities if u.id == f.universityId), "your university")
        parts.append(f"within {f.maxDistanceKm:g} km of {uni}")
    if f.forGender:
        parts.append("open to " + ("women" if f.forGender == "female" else "men"))
    return ", ".join(parts)


@router.post("/assistant/search", operation_id="askAssistant",
             summary="Describe what you need in your own words; get matching listings",
             responses=error_responses(400, 401))
async def ask_assistant(body: AssistantQuery, user_id: CurrentUserId, session: SessionDep) -> AssistantReply:
    # Step 1: context (who is asking + known places).
    viewer = await active_user(session, user_id)
    gender = await session.scalar(select(m.User.gender).where(m.User.id == viewer.id))
    universities = (await session.execute(select(m.University.id, m.University.short_name, m.University.name_en))).all()
    neighborhoods = (await session.execute(select(m.Neighborhood.id, m.Neighborhood.name_en))).all()
    ctx = Context(
        universities=[
            Place(u.id, u.short_name, (u.name_en, u.name_en.split(",")[0].split(" – ")[0], *NICKNAMES.get(u.short_name, ())))
            for u in universities
        ],
        neighborhoods=[Place(n.id, n.name_en) for n in neighborhoods],
        user_gender=gender,
        user_university_id=viewer.university_id,
    )
    # Step 2: sentence → filters. `source` is "openai" or "rules".
    filters, source = await extract(body.message, ctx)

    # Steps 3-4: Search; if nothing matches, loosen the narrowest filters one at a time.
    relaxed: list[str] = []
    current = filters.model_copy()
    while True:
        page = await listings.search(session, _search_params(current))
        droppable = next((name for name in RELAX_ORDER if getattr(current, name) is not None), None)
        if page.total or droppable is None:
            break
        setattr(current, droppable, None)
        relaxed.append(droppable)

    # Step 5: write the reply sentence.
    description = _describe(filters, ctx)
    if page.total and relaxed:
        dropped = " and ".join(FILTER_NAMES[name] for name in relaxed)
        reply = f"I couldn't find {description}, so I relaxed {dropped}. Here {'is' if page.total == 1 else 'are'} {page.total}:"
    elif page.total:
        reply = f"I found {page.total} {'match' if page.total == 1 else 'matches'} for {description}."
    else:
        reply = f"I couldn't find {description} right now. Try a higher budget or another area."

    # Log the question (the admin panel counts these).
    session.add(
        m.AiQuery(user_id=viewer.id, query_text=body.message,
                  extracted_filters={**filters.model_dump(exclude_none=True), "source": source}, result_count=page.total)
    )
    await session.commit()
    return AssistantReply(reply=reply, filters=filters, relaxed=relaxed, listings=page.items, total=page.total, source=source)
