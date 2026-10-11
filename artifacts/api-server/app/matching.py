"""Roommate compatibility: a transparent 0-100 score with reasons.

Each factor has a fixed weight (they add up to 100). A factor that fits well
is reported as a highlight, a clear mismatch as a conflict, so the app can say
*why* two students match instead of showing a bare number.

    budget 25 · cleanliness 15 · situation 10 · area 10 · sleep 10 · smoking 10
    move-in 5 · guests 5 · study noise 5 · pets 3 · cooking 2

HOW THE SCORE IS BUILT (simple version):
  For each factor we decide how well the two students fit, as a number from 0 to 1
  (1 = perfect, 0 = clash), then multiply by the factor's weight and add it up.
  Example: same cleanliness level → 1.0 × 15 = 15 points.
           one smokes indoors, the other doesn't smoke → 0.0 × 10 = 0 points.
  A total of 100 means they match on everything.
"""

from dataclasses import dataclass, field
from typing import Protocol

# Turn words into numbers so we can measure "how far apart" two answers are.
GUESTS = {"rarely": 0, "sometimes": 1, "often": 2}
COOKING = {"rarely": 0, "sometimes": 1, "often": 2}


# The fields a roommate profile must have to be compared (matches the RoommateProfile table).
class Profile(Protocol):
    situation: str
    budget_min: int
    budget_max: int
    preferred_neighborhood_ids: list[int]
    move_in_date: object  # datetime.date
    sleep_schedule: str
    cleanliness: int
    smoking: str
    guests: str
    study_noise: str
    cooking: str
    pets: str
    interests: list[str]


# The result of comparing two students.
@dataclass
class Match:
    score: int  # 0-100
    highlights: list[str] = field(default_factory=list)  # what fits well, e.g. ["budget", "sleep"]
    conflicts: list[str] = field(default_factory=list)  # clear clashes, e.g. ["smoking"]
    shared_interests: list[str] = field(default_factory=list)  # e.g. ["football", "music"]


# THE MAIN FUNCTION: compares my roommate profile with another student's and returns a Match.
# Called by routers/roommates.py for every student shown in the Roommates tab.
def compatibility(me: Profile, other: Profile, *, same_university: bool = False) -> Match:
    points = 0.0
    highlights: list[str] = []
    conflicts: list[str] = []

    # Helper: adds weight × value to the score. If the fit is very good it is a "highlight",
    # if it is very bad it is a "conflict" (these become the reasons shown in the app).
    def add(weight: float, value: float, reason: str, good: float = 0.75, bad: float = 0.0) -> None:
        """Add `weight * value` (value 0..1); flag the reason if it is clearly good or bad."""
        nonlocal points
        points += weight * value
        if value >= good:
            highlights.append(reason)
        elif value <= bad:
            conflicts.append(reason)

    # Budget: do the ranges overlap, and by how much of the narrower one?
    low, high = max(me.budget_min, other.budget_min), min(me.budget_max, other.budget_max)
    if high >= low:
        narrower = min(me.budget_max - me.budget_min, other.budget_max - other.budget_min)
        overlap = 1.0 if narrower == 0 else min(1.0, (high - low) / narrower)
        add(25, 0.6 + 0.4 * overlap, "budget")
    else:
        add(25, 0.0, "budget")

    # Situation: one has a place and the other needs one is the ideal pair.
    situations = {me.situation, other.situation}
    add(10, 1.0 if situations == {"have_place", "need_place"} else 0.6 if situations == {"need_place"} else 0.2, "situation", bad=0.2)

    # Area: any preferred neighborhood in common (no preference counts as half).
    mine, theirs = set(me.preferred_neighborhood_ids or []), set(other.preferred_neighborhood_ids or [])
    add(10, 1.0 if mine & theirs else 0.5 if not mine or not theirs else 0.0, "area")

    # Move-in date: within a month is fine, two months is a stretch.
    gap = abs((me.move_in_date - other.move_in_date).days)  # type: ignore[operator]
    add(5, 1.0 if gap <= 30 else 0.5 if gap <= 60 else 0.0, "moveIn")

    # Sleep: same rhythm, or one is flexible; early vs late clashes.
    sleep = {me.sleep_schedule, other.sleep_schedule}
    add(10, 1.0 if len(sleep) == 1 else 0.7 if "flexible" in sleep else 0.0, "sleep", good=1.0)

    # Cleanliness 1-5: each step apart costs.
    add(15, {0: 1.0, 1: 0.75, 2: 0.4}.get(abs(me.cleanliness - other.cleanliness), 0.0), "cleanliness", bad=0.4)

    # Smoking: a non-smoker and a smoker indoors is the clash.
    smoking = {me.smoking, other.smoking}
    add(10, 1.0 if len(smoking) == 1 else 0.0 if smoking == {"no", "yes"} else 0.6, "smoking", good=1.0)

    # Guests: "rarely" vs "often" is the biggest difference (0 points); same answer = full points.
    add(5, 1.0 - abs(GUESTS[me.guests] - GUESTS[other.guests]) / 2, "guests", good=1.0)
    # Study noise: same preference = full points, different = 40%.
    add(5, 1.0 if me.study_noise == other.study_noise else 0.4, "studyNoise", good=1.0, bad=-1)
    # Pets: same answer or nothing.
    add(3, 1.0 if me.pets == other.pets else 0.0, "pets", good=1.0)
    # Cooking: like guests, compared on a 0-2 scale.
    add(2, 1.0 - abs(COOKING[me.cooking] - COOKING[other.cooking]) / 2, "cooking", good=1.0, bad=-1)

    # Interests and same university don't add points, they are just shown as extra reasons.
    shared = sorted({i.lower() for i in me.interests or []} & {i.lower() for i in other.interests or []})
    if shared:
        highlights.append("interests")
    if same_university:
        highlights.append("university")

    # Round to a whole number, e.g. 79.6 → 80.
    return Match(score=round(points), highlights=highlights, conflicts=conflicts, shared_interests=shared)
