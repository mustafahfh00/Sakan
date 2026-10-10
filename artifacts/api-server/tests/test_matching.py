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
