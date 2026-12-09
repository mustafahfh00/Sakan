"""The slot-matching algorithm on its own (no database): app/scheduling.py."""

import datetime as dt

from app.scheduling import TZ, Availability, DayBlock, Window, local

SUNDAY = dt.date(2030, 1, 6)  # weekday() == 6
NOW = dt.datetime(2030, 1, 1, 8, 0, tzinfo=TZ)
T = dt.time


def base(**kw):
    return Availability(duration=dt.timedelta(minutes=30), min_notice=dt.timedelta(hours=0),
                        owner_windows=[Window(6, T(14), T(17))], **kw)


def starts(av, days=1):
    return [s.astimezone(TZ).strftime("%H:%M") for s, _ in av.slots(SUNDAY, days, NOW)]


def test_owner_window_is_cut_into_slots():
    assert starts(base()) == ["14:00", "14:30", "15:00", "15:30", "16:00", "16:30"]


def test_student_classes_move_the_first_slot_after_them():
    """The example from the brief: owner free 14:00-17:00, student has classes until 15:30."""
    av = base(student_busy_windows=[Window(6, T(9), T(15, 30))])
    assert starts(av) == ["15:30", "16:00", "16:30"]


def test_class_ending_between_slot_boundaries_still_finds_the_next_free_time():
    av = base(student_busy_windows=[Window(6, T(9), T(15, 45))])
    assert starts(av)[0] == "15:45"


def test_existing_owner_appointment_and_buffer_are_respected():
    taken = (local(SUNDAY, T(15)), local(SUNDAY, T(15, 30)))
    av = base(owner_busy=[taken], buffer=dt.timedelta(minutes=15))
    got = starts(av)
    assert "15:00" not in got and "14:30" not in got  # 14:30-15:00 touches the 15-minute buffer
    assert "15:45" in got or "16:00" in got


def test_students_other_appointment_blocks_the_time():
    av = base(student_busy=[(local(SUNDAY, T(14)), local(SUNDAY, T(15)))])
    assert starts(av)[0] == "15:00"


def test_blocked_date_and_partial_block():
    assert starts(base(owner_blocks=[DayBlock(SUNDAY, None, None)])) == []
    assert starts(base(owner_blocks=[DayBlock(SUNDAY, T(14), T(16))]))[0] == "16:00"
    assert starts(base(student_blocks=[DayBlock(SUNDAY, None, None)])) == []


def test_student_free_times_restrict_the_slots():
    av = base(student_free_windows=[Window(6, T(16), T(17))])
    assert starts(av) == ["16:00", "16:30"]
    # free times on another weekday only: nothing on Sunday
    assert starts(base(student_free_windows=[Window(0, T(9), T(18))])) == []


def test_past_times_and_minimum_notice():
    now = dt.datetime.combine(SUNDAY, T(15, 10), tzinfo=TZ)
    av = Availability(duration=dt.timedelta(minutes=30), min_notice=dt.timedelta(hours=1), owner_windows=[Window(6, T(14), T(17))])
    got = [s.astimezone(TZ).strftime("%H:%M") for s, _ in av.slots(SUNDAY, 1, now)]
    assert got and got[0] >= "16:10"  # nothing before now + 1 hour


def test_is_free_matches_slots_and_rejects_outside_windows():
    av = base()
    assert av.is_free(local(SUNDAY, T(14, 15)), NOW)  # any time inside a window is bookable
    assert not av.is_free(local(SUNDAY, T(16, 45)), NOW)  # would end after 17:00
    assert not av.is_free(local(SUNDAY + dt.timedelta(days=1), T(14)), NOW)  # Monday has no window


def test_no_owner_hours_means_no_slots():
    assert Availability(duration=dt.timedelta(minutes=30)).slots(SUNDAY, 7, NOW) == []
