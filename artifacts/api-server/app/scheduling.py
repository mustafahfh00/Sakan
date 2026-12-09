"""Viewing-slot matching. Pure functions: no database, so they are easy to test.

THE IDEA
  An owner says "I can show my home on Sunday 14:00-17:00 and Tuesday 10:00-12:00".
  A student may say "I have classes Sunday until 15:30" (busy) and/or "I'm only free after 13:00" (free).
  A slot is OFFERED only if ALL of these are true:
    1. it lies fully inside one of the owner's weekly windows and not in a blocked date;
    2. it starts after now + the owner's minimum notice, within the booking horizon;
    3. it does not overlap another open viewing of the owner (plus the owner's buffer time);
    4. it does not overlap another open viewing of the student;
    5. it does not overlap the student's busy times or blocked dates;
    6. if the student listed "free" times, it lies fully inside one of them.
  Slots are built greedily inside each window: take the first start that passes every rule, move on by one
  slot length plus the buffer, otherwise try again 15 minutes later. That is how "classes until 15:30" turns an
  owner window of 14:00-17:00 into offers starting at 15:30.

All wall-clock times are in Asia/Baghdad (UTC+3, no daylight saving). Weekdays: 0 = Monday ... 6 = Sunday.
"""

import datetime as dt
from dataclasses import dataclass, field
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Asia/Baghdad")
STEP = dt.timedelta(minutes=15)


@dataclass(frozen=True)
class Window:
    weekday: int
    start: dt.time
    end: dt.time


@dataclass(frozen=True)
class DayBlock:
    day: dt.date
    start: dt.time | None  # None = the whole day
    end: dt.time | None


Interval = tuple[dt.datetime, dt.datetime]


def local(day: dt.date, at: dt.time) -> dt.datetime:
    return dt.datetime.combine(day, at, tzinfo=TZ)


def _overlap(a: Interval, b: Interval) -> bool:
    return a[0] < b[1] and b[0] < a[1]


def _widen(interval: Interval, by: dt.timedelta) -> Interval:
    return (interval[0] - by, interval[1] + by)


@dataclass
class Availability:
    """Everything needed to decide whether a time works for ONE owner and ONE student."""

    duration: dt.timedelta
    buffer: dt.timedelta = dt.timedelta(0)
    min_notice: dt.timedelta = dt.timedelta(hours=2)
    owner_windows: list[Window] = field(default_factory=list)
    owner_blocks: list[DayBlock] = field(default_factory=list)
    owner_busy: list[Interval] = field(default_factory=list)  # the owner's other open viewings
    student_busy_windows: list[Window] = field(default_factory=list)  # classes, work...
    student_free_windows: list[Window] = field(default_factory=list)  # optional: "only these times"
    student_blocks: list[DayBlock] = field(default_factory=list)
    student_busy: list[Interval] = field(default_factory=list)  # the student's other open viewings

    @property
    def student_schedule_used(self) -> bool:
        return bool(self.student_busy_windows or self.student_free_windows or self.student_blocks)

    # ---- helpers
    def _windows_on(self, windows: list[Window], day: dt.date) -> list[Interval]:
        return [(local(day, w.start), local(day, w.end)) for w in windows if w.weekday == day.weekday()]

    def _blocks_on(self, blocks: list[DayBlock], day: dt.date) -> list[Interval]:
        out: list[Interval] = []
        for b in blocks:
            if b.day != day:
                continue
            if b.start is None or b.end is None:
                out.append((local(day, dt.time.min), local(day, dt.time.min) + dt.timedelta(days=1)))
            else:
                out.append((local(day, b.start), local(day, b.end)))
        return out

    # ---- the one rule that decides everything
    def is_free(self, start: dt.datetime, now: dt.datetime) -> bool:
        """Can a viewing start exactly at `start` (timezone-aware)?"""
        start = start.astimezone(TZ)
        cand: Interval = (start, start + self.duration)
        day = start.date()
        if start < now + self.min_notice:
            return False
        # 1. inside an owner window on the same local day, and not in a blocked date
        if not any(w[0] <= cand[0] and cand[1] <= w[1] for w in self._windows_on(self.owner_windows, day)):
            return False
        if any(_overlap(cand, b) for b in self._blocks_on(self.owner_blocks, day)):
            return False
        # 3. other viewings of the owner (with buffer)
        if any(_overlap(cand, _widen(b, self.buffer)) for b in self.owner_busy):
            return False
        # 4. other viewings of the student
        if any(_overlap(cand, b) for b in self.student_busy):
            return False
        # 5. the student's classes / busy times / blocked dates
        if any(_overlap(cand, b) for b in self._windows_on(self.student_busy_windows, day)):
            return False
        if any(_overlap(cand, b) for b in self._blocks_on(self.student_blocks, day)):
            return False
        # 6. if the student listed free times, stay inside them
        if self.student_free_windows:
            if not any(w[0] <= cand[0] and cand[1] <= w[1] for w in self._windows_on(self.student_free_windows, day)):
                return False
        return True

    def slots(self, from_day: dt.date, days: int, now: dt.datetime) -> list[Interval]:
        """All offered slots from `from_day` for `days` days, earliest first."""
        found: list[Interval] = []
        for offset in range(days):
            day = from_day + dt.timedelta(days=offset)
            for window in sorted(self._windows_on(self.owner_windows, day)):
                cursor = window[0]
                while cursor + self.duration <= window[1]:
                    if self.is_free(cursor, now):
                        found.append((cursor, cursor + self.duration))
                        cursor += self.duration + self.buffer
                    else:
                        cursor += STEP
        return found
