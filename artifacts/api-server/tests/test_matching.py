import datetime as dt
from types import SimpleNamespace

from app.matching import compatibility


def profile(**overrides):
    base = dict(
        situation="need_place", budget_min=200_000, budget_max=350_000, preferred_neighborhood_ids=[1, 2],
        move_in_date=dt.date(2026, 11, 1), sleep_schedule="early", cleanliness=4, smoking="no",
        guests="sometimes", study_noise="quiet", cooking="sometimes", pets="no", interests=["Reading", "football"],
    )
    return SimpleNamespace(**{**base, **overrides})


def test_ideal_pair_scores_100():
    result = compatibility(profile(situation="have_place"), profile(), same_university=True)
    assert result.score == 100
    assert result.conflicts == []
    assert {"budget", "situation", "area", "sleep", "cleanliness", "smoking", "university", "interests"} <= set(result.highlights)
    assert result.shared_interests == ["football", "reading"]  # case-insensitive


def test_clear_mismatches_are_conflicts():
    other = profile(
        budget_min=500_000, budget_max=700_000, sleep_schedule="late", cleanliness=1, smoking="yes",
        guests="often", pets="ok", preferred_neighborhood_ids=[9], move_in_date=dt.date(2027, 3, 1), interests=[],
    )
    result = compatibility(profile(guests="rarely"), other)
    assert result.score < 30
    assert {"budget", "sleep", "cleanliness", "smoking", "guests", "pets", "area", "moveIn"} <= set(result.conflicts)
    assert "interests" not in result.highlights


def test_partial_fits_are_neither_highlight_nor_conflict():
    result = compatibility(profile(), profile(sleep_schedule="flexible", cleanliness=3, smoking="outside"))
    for reason in ("sleep", "smoking"):
        assert reason not in result.highlights and reason not in result.conflicts
    assert "cleanliness" in result.highlights  # one step apart is still good


def test_score_is_symmetric():
    a = profile(budget_min=100_000, budget_max=300_000, cleanliness=2, sleep_schedule="flexible")
    b = profile(budget_min=250_000, budget_max=500_000, situation="have_place")
    assert compatibility(a, b).score == compatibility(b, a).score


# ---------------------------------------------------------------- search criteria
from app.matching import Wanted  # noqa: E402


def test_no_criteria_is_the_same_as_before():
    a, b = profile(), profile(situation="have_place", cleanliness=3)
    assert compatibility(a, b, wanted=Wanted()).score == compatibility(a, b).score


def test_search_budget_replaces_profile_budget():
    me, other = profile(), profile(budget_min=600_000, budget_max=800_000)
    assert "budget" in compatibility(me, other).conflicts
    result = compatibility(me, other, wanted=Wanted(budget_min=600_000, budget_max=900_000))
    assert "budget" in result.highlights and "budget" not in result.conflicts
    assert me.budget_min == 200_000  # the profile itself is untouched


def test_wanted_trait_clash_is_a_dealbreaker():
    me, smoker = profile(smoking="yes"), profile(smoking="yes")
    assert compatibility(me, smoker).dealbreakers == []  # two smokers fit on their own habits
    result = compatibility(me, smoker, wanted=Wanted(smoking="no"))
    assert result.dealbreakers == ["smoking"]


def test_wanted_minimum_cleanliness_accepts_tidier_people():
    me = profile(cleanliness=2)
    tidy = profile(cleanliness=5)
    assert "cleanliness" in compatibility(me, tidy).conflicts
    assert "cleanliness" in compatibility(me, tidy, wanted=Wanted(min_cleanliness=4)).highlights


def test_score_stays_between_0_and_100_with_criteria():
    wanted = Wanted(sleep_schedule="early", min_cleanliness=5, smoking="no", guests="rarely", quiet_study=True, no_pets=True)
    perfect = profile(situation="have_place", guests="rarely", cleanliness=5)
    assert compatibility(profile(), perfect, wanted=wanted).score == 100
    awful = profile(sleep_schedule="late", cleanliness=1, smoking="yes", guests="often", study_noise="dont_mind",
                    pets="ok", budget_min=900_000, budget_max=990_000, preferred_neighborhood_ids=[7])
    assert 0 <= compatibility(profile(), awful, wanted=wanted).score < 20
