"""AI housing assistant: turn a student's sentence into search filters.

Two interchangeable extractors produce the same AssistantFilters:

* OpenAI (the proposal's choice) when OPENAI_API_KEY is set: the model only
  extracts filters as JSON; the server validates them and runs the search.
* A built-in rule parser otherwise, or whenever the OpenAI call fails, so the
  assistant (and the demo) keeps working without a key or a network.

Searching is always done by our own database, so the assistant can only ever
show listings that really exist.
"""

import json
import logging
import os
import re
from dataclasses import dataclass

import httpx
from pydantic import ValidationError

from .schemas import AssistantFilters

logger = logging.getLogger("sakan.assistant")


@dataclass
class Place:
    id: int
    name: str
    aliases: tuple[str, ...] = ()


@dataclass
class Context:
    universities: list[Place]  # name = short name, aliases = full names
    neighborhoods: list[Place]
    user_gender: str | None
    user_university_id: int | None


# ---------------------------------------------------------------- rule parser
WORD_NUMBERS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "a": 1, "single": 1}
NUM = r"(\d+(?:[.,]\d+)?|one|two|three|four|five|six)"
AMOUNT = re.compile(r"(\$\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k\b|thousand|million|m\b|iqd|dinars?|usd|\$|dollars?)?", re.I)


def _number(text: str) -> float:
    word = text.lower()
    return float(WORD_NUMBERS[word]) if word in WORD_NUMBERS else float(word.replace(",", ""))


def _amounts(text: str, currency: str) -> list[int]:
    values = []
    for match in AMOUNT.finditer(text):
        raw, unit = match.group(2), (match.group(3) or "").lower()
        after = text[match.end() : match.end() + 12].lower()
        if re.match(r"\s*(bed|bedroom|room|people|person|student|roommate|km|kilomet|minute|bath)", after):
            continue  # "2 bedrooms", "3 km", "2 people" aren't money
        value = float(raw.replace(",", ""))
        if unit in ("k", "thousand"):
            value *= 1_000
        elif unit in ("m", "million"):
            value *= 1_000_000
        elif currency == "IQD" and value < 5_000 and not unit:
            value *= 1_000  # "under 300" in dinars means 300,000
        values.append(int(value))
    return values


def parse_rules(text: str, ctx: Context) -> AssistantFilters:
    t = " " + text.lower().replace("’", "'") + " "
    f: dict = {}

    currency = "USD" if re.search(r"\$|\busd\b|dollar", t) else "IQD"
    amounts = _amounts(t, currency)
    if amounts:
        f["currency"] = currency
        if len(amounts) >= 2 and re.search(r"between|from .* to|\d\s*-\s*\d|\bto\b", t):
            f["minRent"], f["maxRent"] = min(amounts[:2]), max(amounts[:2])
        elif re.search(r"\b(over|above|more than|at least|minimum|min)\b", t):
            f["minRent"] = amounts[0]
        else:  # "under 300k", "budget 300k", or just "300k"
            f["maxRent"] = amounts[0]

    if m := re.search(NUM + r"\s*[- ]?(?:bed|bedroom|bedrooms|br)\b", t):
        f["minBedrooms"] = int(_number(m.group(1)))
    if m := re.search(r"for\s+" + NUM + r"\s+(?:people|persons|students|of us|girls|boys)", t):
        f["minOccupants"] = int(_number(m.group(1)))
    elif m := re.search(r"with\s+" + NUM + r"\s+(?:roommates?|friends?|others?)", t):
        f["minOccupants"] = int(_number(m.group(1))) + 1

    if re.search(r"\bshared\b|\bshare a room\b", t):
        f["type"] = "shared_room"
    elif re.search(r"\b(apartment|flat|house|whole place)\b", t):
        f["type"] = "apartment"
    elif re.search(r"\b(private room|room|studio)\b", t):
        f["type"] = "private_room"

    if re.search(r"\b(unfurnished|not furnished|without furniture)\b", t):
        f["furnished"] = "no"
    elif re.search(r"\b(partly|partially|semi)[- ]furnished\b", t):
        f["furnished"] = "partial"
    elif re.search(r"\bfurnished\b", t):
        f["furnished"] = "yes"

    if re.search(r"\b(girls?|female|women|woman|ladies|lady)\b", t):
        f["forGender"] = "female"
    elif re.search(r"\b(boys?|male|men|man|guys)\b", t):
        f["forGender"] = "male"
    elif ctx.user_gender:
        f["forGender"] = ctx.user_gender  # by default, only places open to the student

    for uni in ctx.universities:
        names = (uni.name.lower(), *[alias.lower() for alias in uni.aliases])
        if any(re.search(r"\b" + re.escape(name) + r"\b", t) for name in names):
            f["universityId"] = uni.id
            break
    if "universityId" not in f and re.search(r"\b(my (university|uni|campus|college)|campus|the university)\b", t):
        if ctx.user_university_id:
            f["universityId"] = ctx.user_university_id
    if "universityId" in f:
        if re.search(r"walking distance|walk to", t):
            f["maxDistanceKm"] = 1.5
        elif re.search(r"\b(near|close to|next to|nearby|around)\b", t):
            f["maxDistanceKm"] = 3
        f["sort"] = "distance"
    elif ctx.user_university_id:
        f["universityId"] = ctx.user_university_id  # adds distances to the results

    for place in ctx.neighborhoods:
        if re.search(r"\b" + re.escape(place.name.lower()) + r"\b", t):
            f["neighborhoodId"] = place.id
            break

    if re.search(r"\b(cheap|cheapest|lowest|affordable|budget friendly)\b", t):
        f["sort"] = "price_asc"
    return AssistantFilters.model_validate(f)


# ---------------------------------------------------------------- OpenAI
SYSTEM_PROMPT = """You turn a university student's housing request in Sulaimani, Iraq into search filters.
Reply with ONLY a JSON object using these optional keys:
type ("apartment"|"private_room"|"shared_room"), minRent, maxRent (integers), currency ("IQD"|"USD", default IQD),
minBedrooms, minOccupants (integers), furnished ("yes"|"no"|"partial"), forGender ("male"|"female"),
university (one of: {universities}), neighborhood (one of: {neighborhoods}),
maxDistanceKm (number, only with university), sort ("newest"|"price_asc"|"price_desc"|"distance").
Amounts like "300k" mean 300000. Leave out anything the student did not ask for. Never invent places."""


async def parse_openai(text: str, ctx: Context) -> AssistantFilters:
    api_key = os.environ["OPENAI_API_KEY"]
    prompt = SYSTEM_PROMPT.format(
        universities=", ".join(u.name for u in ctx.universities),
        neighborhoods=", ".join(n.name for n in ctx.neighborhoods),
    )
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.post(
            os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1") + "/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "model": os.environ.get("OPENAI_MODEL", "gpt-4o-mini"),
                "response_format": {"type": "json_object"},
                "temperature": 0,
                "messages": [{"role": "system", "content": prompt}, {"role": "user", "content": text}],
            },
        )
        response.raise_for_status()
    raw = json.loads(response.json()["choices"][0]["message"]["content"])

    # Map names back to our ids; anything unknown is simply dropped.
    by_name = lambda places, name: next((p.id for p in places if p.name.lower() == str(name).lower()), None)  # noqa: E731
    if "university" in raw:
        raw["universityId"] = by_name(ctx.universities, raw.pop("university"))
    if "neighborhood" in raw:
        raw["neighborhoodId"] = by_name(ctx.neighborhoods, raw.pop("neighborhood"))
    allowed = set(AssistantFilters.model_fields)
    filters = AssistantFilters.model_validate({k: v for k, v in raw.items() if k in allowed and v is not None})
    if filters.forGender is None and ctx.user_gender:
        filters.forGender = ctx.user_gender  # type: ignore[assignment]
    if filters.universityId is None and ctx.user_university_id:
        filters.universityId = ctx.user_university_id
    if filters.sort == "distance" and filters.universityId is None:
        filters.sort = "newest"
    return filters


async def extract(text: str, ctx: Context) -> tuple[AssistantFilters, str]:
    if os.environ.get("OPENAI_API_KEY"):
        try:
            return await parse_openai(text, ctx), "openai"
        except (httpx.HTTPError, KeyError, ValueError, ValidationError, json.JSONDecodeError) as error:
            logger.warning("OpenAI extraction failed, using rules instead: %s", error)
    return parse_rules(text, ctx), "rules"


# Filters to drop, in order, when nothing matches.
RELAX_ORDER = ["maxDistanceKm", "neighborhoodId", "furnished", "minBedrooms", "minOccupants", "type", "minRent"]
