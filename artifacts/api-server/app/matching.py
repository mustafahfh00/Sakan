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

SEARCH CRITERIA (the `Wanted` object) — what a student is looking for in ONE search:
  - budget, situation and areas REPLACE the values saved in my profile for this search only,
    so the same student can look for a different budget tomorrow without editing their profile.
  - "wanted" traits (e.g. non-smokers only, early sleeper) compare the other student with what
    I asked for instead of with my own habits. They count DOUBLE, and a clear clash on one of
    them is a "dealbreaker": the router hides that student from the results.
  My own lifestyle (from my profile) is never changed — it is still used for every trait I
  didn't ask about. The score is divided by the weights used, so it stays 0-100.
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


# What I'm looking for in ONE search (all optional; None / False = "use my profile" or "doesn't matter").
@dataclass
class Wanted:
    situation: str | None = None  # my situation for this search
    budget_min: int | None = None
    budget_max: int | None = None
    area_ids: list[int] | None = None  # [] = any area
    sleep_schedule: str | None = None  # "early" | "late"
    min_cleanliness: int | None = None  # 1-5
    smoking: str | None = None  # the most I accept: "no" | "outside"
    guests: str | None = None  # the most I accept: "rarely" | "sometimes"
    quiet_study: bool = False
    no_pets: bool = False


# The result of comparing two students.
@dataclass
class Match:
    score: int  # 0-100
    highlights: list[str] = field(default_factory=list)  # what fits well, e.g. ["budget", "sleep"]
    conflicts: list[str] = field(default_factory=list)  # clear clashes, e.g. ["smoking"]
    shared_interests: list[str] = field(default_factory=list)  # e.g. ["football", "music"]
    dealbreakers: list[str] = field(default_factory=list)  # clashes with something I asked for


# THE MAIN FUNCTION: compares my roommate profile with another student's and returns a Match.
# Called by routers/roommates.py for every student shown in the Roommates tab.
# `wanted` = this search's criteria (see the top of the file); None = use my profile only.
def compatibility(me: Profile, other: Profile, *, same_university: bool = False, wanted: Wanted | None = None) -> Match:
    w = wanted or Wanted()
    points = 0.0
    total = 0.0
    highlights: list[str] = []
    conflicts: list[str] = []
    dealbreakers: list[str] = []

    # Helper: adds weight × value to the score. If the fit is very good it is a "highlight",
    # if it is very bad it is a "conflict" (these become the reasons shown in the app).
    # A trait I explicitly asked for counts double, and a clash on it is a dealbreaker.
    def add(weight: float, value: float, reason: str, good: float = 0.75, bad: float = 0.0, asked: bool = False) -> None:
        """Add `weight * value` (value 0..1); flag the reason if it is clearly good or bad."""
        nonlocal points, total
        if asked:
            weight *= 2
        points += weight * value
        total += weight
        if value >= good:
            highlights.append(reason)
        elif value <= bad:
            conflicts.append(reason)
            if asked:
                dealbreakers.append(reason)

    # Budget: do the ranges overlap, and by how much of the narrower one?
    # This search's budget replaces my profile's (a missing end keeps the profile's value).
    my_max = w.budget_max if w.budget_max is not None else max(me.budget_max, w.budget_min or 0)
    my_min = w.budget_min if w.budget_min is not None else min(me.budget_min, my_max)
    low, high = max(my_min, other.budget_min), min(my_max, other.budget_max)
    if high >= low:
        narrower = min(my_max - my_min, other.budget_max - other.budget_min)
        overlap = 1.0 if narrower == 0 else min(1.0, (high - low) / narrower)
        add(25, 0.6 + 0.4 * overlap, "budget")
    else:
        add(25, 0.0, "budget")

    # Situation: one has a place and the other needs one is the ideal pair.
    situations = {w.situation or me.situation, other.situation}
    add(10, 1.0 if situations == {"have_place", "need_place"} else 0.6 if situations == {"need_place"} else 0.2, "situation", bad=0.2)

    # Area: any preferred neighborhood in common (no preference counts as half).
    mine = set(w.area_ids if w.area_ids is not None else me.preferred_neighborhood_ids or [])
    theirs = set(other.preferred_neighborhood_ids or [])
    add(10, 1.0 if mine & theirs else 0.5 if not mine or not theirs else 0.0, "area")

    # Move-in date: within a month is fine, two months is a stretch.
    gap = abs((me.move_in_date - other.move_in_date).days)  # type: ignore[operator]
    add(5, 1.0 if gap <= 30 else 0.5 if gap <= 60 else 0.0, "moveIn")

    # Sleep: same rhythm, or one is flexible; early vs late clashes.
    if w.sleep_schedule:
        add(10, 1.0 if other.sleep_schedule == w.sleep_schedule else 0.7 if other.sleep_schedule == "flexible" else 0.0,
            "sleep", good=1.0, asked=True)
    else:
        sleep = {me.sleep_schedule, other.sleep_schedule}
        add(10, 1.0 if len(sleep) == 1 else 0.7 if "flexible" in sleep else 0.0, "sleep", good=1.0)

    # Cleanliness 1-5: each step apart costs. Asked for a minimum: at least that tidy is perfect.
    if w.min_cleanliness:
        short = w.min_cleanliness - other.cleanliness
        add(15, 1.0 if short <= 0 else 0.5 if short == 1 else 0.0, "cleanliness", asked=True)
    else:
        add(15, {0: 1.0, 1: 0.75, 2: 0.4}.get(abs(me.cleanliness - other.cleanliness), 0.0), "cleanliness", bad=0.4)

    # Smoking: a non-smoker and a smoker indoors is the clash.
    if w.smoking == "no":  # non-smokers only
        add(10, 1.0 if other.smoking == "no" else 0.0, "smoking", good=1.0, asked=True)
    elif w.smoking == "outside":  # smoking outside is fine, indoors is not
        add(10, 0.0 if other.smoking == "yes" else 1.0, "smoking", good=1.0, asked=True)
    else:
        smoking = {me.smoking, other.smoking}
        add(10, 1.0 if len(smoking) == 1 else 0.0 if smoking == {"no", "yes"} else 0.6, "smoking", good=1.0)

    # Guests: "rarely" vs "often" is the biggest difference (0 points); same answer = full points.
    if w.guests:
        extra = GUESTS[other.guests] - GUESTS[w.guests]  # how many steps MORE than I accept
        add(5, 1.0 if extra <= 0 else 0.5 if extra == 1 else 0.0, "guests", good=1.0, asked=True)
    else:
        add(5, 1.0 - abs(GUESTS[me.guests] - GUESTS[other.guests]) / 2, "guests", good=1.0)
    # Study noise: same preference = full points, different = 40%.
    study = "quiet" if w.quiet_study else me.study_noise
    add(5, 1.0 if study == other.study_noise else 0.4, "studyNoise", good=1.0, bad=-1, asked=w.quiet_study)
    # Pets: same answer or nothing.
    pets = "no" if w.no_pets else me.pets
    add(3, 1.0 if pets == other.pets else 0.0, "pets", good=1.0, asked=w.no_pets)
    # Cooking: like guests, compared on a 0-2 scale.
    add(2, 1.0 - abs(COOKING[me.cooking] - COOKING[other.cooking]) / 2, "cooking", good=1.0, bad=-1)

    # Interests and same university don't add points, they are just shown as extra reasons.
    shared = sorted({i.lower() for i in me.interests or []} & {i.lower() for i in other.interests or []})
    if shared:
        highlights.append("interests")
    if same_university:
        highlights.append("university")

    # Scale to 0-100 and round to a whole number, e.g. 79.6 → 80.
    # Without search criteria the weights add up to exactly 100, as described at the top.
    return Match(
        score=round(points * 100 / total),
        highlights=highlights,
        conflicts=conflicts,
        shared_interests=shared,
        dealbreakers=dealbreakers,
    )
