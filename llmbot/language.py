"""Reads dates, periods, amounts and names out of a sentence.

Small models are unreliable at exactly these, so for them the app does it.
"""

import calendar
import re
from datetime import date, timedelta
from decimal import Decimal

MONTHS = {name.lower(): i for i, name in enumerate(calendar.month_name) if name}
MONTHS |= {name.lower(): i for i, name in enumerate(calendar.month_abbr) if name}
MONTHS["sept"] = 9
MONTH = "(" + "|".join(sorted(MONTHS, key=len, reverse=True)) + ")"
DAYS = [d.lower() for d in calendar.day_name]
WORDS = {"a": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "twelve": 12}
UNIT = r"k|l|lakhs?|lacs?|cr|crores?"
RS = re.compile(r"\brs\b\.?\s*", re.I)
COUNT = r"(\d{1,3}|" + "|".join(WORDS) + ")"
ISO = r"\b(\d{4})-(\d{2})-(\d{2})\b"
MONTH_DAY = rf"\b{MONTH}\.?\s+(\d{{1,2}})(?:st|nd|rd|th)?\b(?:,?\s+(\d{{4}}))?"
DAY_MONTH = rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+)?{MONTH}\b(?:,?\s+(\d{{4}}))?"
MONTH_YEAR = rf"\b{MONTH}\b\.?(?:\s+(\d{{4}}))?"


def count(raw: str) -> int:
    return WORDS.get(raw) or int(raw)


def month_end(year: int, month: int) -> date:
    return date(year, month, calendar.monthrange(year, month)[1])


def shift(day: date, months: int) -> date:
    index = day.year * 12 + day.month - 1 + months
    year, month = divmod(index, 12)
    return date(year, month + 1, min(day.day, calendar.monthrange(year, month + 1)[1]))


def _real(year, month, day) -> date | None:
    try:
        return date(int(year), int(month), int(day))
    except ValueError:
        return None


def period(text: str, today: date) -> tuple[date, date, str] | None:
    """The past stretch a question is about, with words for it."""
    low = text.lower()
    if m := re.search(rf"\b(?:last|past|previous)\s+{COUNT}\s+(day|week|month)s?\b", low):
        n = max(count(m[1]), 1)
        start = shift(today, -n) + timedelta(days=1) if m[2] == "month" else today - timedelta(days=n * (7 if m[2] == "week" else 1) - 1)
        return start, today, f"the last {n} {m[2]}{'s' if n > 1 else ''}"
    first = today.replace(day=1)
    before = first - timedelta(days=1)
    monday = today - timedelta(days=today.weekday())
    named = {
        r"yesterday": (today - timedelta(days=1), today - timedelta(days=1), "yesterday"),
        r"(?:today|so far today)": (today, today, "today"),
        r"last week": (monday - timedelta(days=7), monday - timedelta(days=1), "last week"),
        r"this week": (monday, today, "this week so far"),
        r"(?:last|previous) month": (before.replace(day=1), before, f"last month ({before:%B %Y})"),
        r"this month": (first, today, f"this month so far ({today:%B %Y})"),
        r"last year": (date(today.year - 1, 1, 1), date(today.year - 1, 12, 31), f"{today.year - 1}"),
        r"(?:this year|year to date|ytd)": (date(today.year, 1, 1), today, f"{today.year} so far"),
    }
    for pattern, found in named.items():
        if re.search(rf"\b{pattern}\b", low):
            return found
    if m := re.search(rf"\b(?:in|during|for|since|of|and|about)\s+{MONTH_YEAR}(?!\s+\d)", low):
        month = MONTHS[m[1]]
        year = int(m[2]) if m[2] else today.year - (month > today.month)
        start, end = date(year, month, 1), month_end(year, month)
        return (start, min(end, today), f"{start:%B %Y}") if start <= today else None
    if m := re.search(r"\b(20\d\d|19\d\d)\b(?!-)", low):
        year = int(m[1])
        if year <= today.year:
            return date(year, 1, 1), min(date(year, 12, 31), today), str(year)
    return None


def _dated(low: str) -> tuple[date | None, int | None, int | None] | None:
    """An explicit date, or the month and day when the year is missing."""
    if m := re.search(ISO, low):
        return _real(*m.groups()), None, None
    if m := re.search(MONTH_DAY, low):
        month, day, year = MONTHS[m[1]], int(m[2]), m[3]
    elif m := re.search(DAY_MONTH, low):
        month, day, year = MONTHS[m[2]], int(m[1]), m[3]
    else:
        return None
    return (_real(year, month, day), None, None) if year else (None, month, day)


def past_day(text: str, today: date) -> date:
    """When a payment happened; today unless the text says otherwise."""
    low = text.lower()
    if found := _dated(low):
        exact, month, day = found
        if exact:
            return exact
        if month:
            for year in range(today.year, max(0, today.year - 9), -1):
                if (guess := _real(year, month, day)) and guess <= today:
                    return guess
    if "yesterday" in low:
        return today - timedelta(days=1)
    for i, name in enumerate(DAYS):
        if re.search(rf"\b(?:on|last)\s+{name}\b", low):
            return today - timedelta(days=(today.weekday() - i) % 7 or 7)
    return today


def deadline(text: str, today: date) -> date | None:
    """When something should be finished: "by June", "in 6 months"."""
    low = text.lower()
    if m := re.search(rf"\b(?:in|within)\s+{COUNT}\s+(day|week|month|year)s?\b", low):
        n = count(m[1])
        if m[2] in ("month", "year"):
            return shift(today, n * (12 if m[2] == "year" else 1))
        return today + timedelta(days=n * (7 if m[2] == "week" else 1))
    if found := _dated(low):
        exact, month, day = found
        if exact:
            return exact
        if month:
            for year in range(today.year, min(10000, today.year + 9)):
                if (guess := _real(year, month, day)) and guess >= today:
                    return guess
        return None
    if re.search(r"\b(?:end of (?:the|this) year|year end)\b", low):
        return date(today.year, 12, 31)
    if "next year" in low:
        return date(today.year + 1, 12, 31)
    if m := re.search(rf"\b(?:by|before|until|in)\s+(?:the end of\s+)?{MONTH_YEAR}", low):
        month = MONTHS[m[1]]
        year = int(m[2]) if m[2] else today.year + (month < today.month)
        return month_end(year, month)
    return None


def amounts(text: str) -> list[Decimal]:
    """Sums of money mentioned, leaving out dates, durations, counts and percentages."""
    low = RS.sub("₹", text.lower())
    for pattern in (
        ISO, MONTH_DAY, DAY_MONTH, MONTH_YEAR,
        r"\b(?:in|by|of|since)\s+(?:19|20)\d\d\b(?![.,]\d)",
        rf"\b{COUNT}\s*(?:days?|weeks?|months?|years?|units?|items?|km)\b",
        r"\d[\d,.]*\s*(?:%|percent)",
    ):
        low = re.sub(pattern, " ", low)
    found = re.findall(r"(?<![\w.])(?:[$€£₹]\s?)?(\d[\d,]*(?:\.\d+)?)\s?(?:(" + UNIT + r")\b)?(?![\w])", low)
    return [Decimal(n.replace(",", "")) * _scale(unit) for n, unit in found]


def _scale(unit: str) -> int:
    unit = unit.lower()
    return 1000 if unit == "k" else 100_000 if unit.startswith("l") else 10_000_000 if unit.startswith("cr") else 1


def _words(text: str) -> set[str]:
    return {w.rstrip("s") for w in re.findall(r"[a-z0-9]+", text.lower()) if len(w) > 2 and w not in {"the", "and", "for", "set"}}


def mentioned(text: str, names) -> str | None:
    """The name a sentence refers to, allowing for part of it ("the food budget")."""
    said, best, score = _words(text), None, 0.0
    for name in names:
        words = _words(name)
        hit = len(words & said) / len(words) if words else 0
        if hit > score:
            best, score = name, hit
    return best if score >= 0.5 else None


def is_question(text: str) -> bool:
    low = text.strip().lower()
    return low.endswith("?") or bool(
        re.match(r"(what|which|when|where|who|whom|why|how|is|are|am|do|does|did|will|should|can|could|would|have|has|show|tell|list)\b", low)
    )


FIGURE = re.compile(r"(?<![\w.])([$€£₹]\s?)?(\d+(?:,\d{2,3})*(?:\.\d+)?)\s?((?:" + UNIT + r")\b|%)?", re.I)


def unsupported(answer: str, *sources: str) -> list[str]:
    """Money-sized figures in an answer that appear nowhere in what it was given."""
    known = [
        (Decimal(n.replace(",", "")) * _scale(unit), unit == "%")
        for s in sources for _, n, unit in FIGURE.findall(RS.sub("₹", s))
    ]
    known_dates = {n for s in sources for n in re.findall(r"\b(?:19|20)\d\d\b", s)}
    out = []
    for symbol, raw, unit in FIGURE.findall(RS.sub("₹", answer)):
        value = Decimal(raw.replace(",", ""))
        if (raw in known_dates and not symbol and not unit) or (value < 100 and not symbol and not unit and "." not in raw):
            continue  # small counts and days of the month
        scale = _scale(unit)
        # Rounded versions of a real figure are fine.
        step = Decimal(scale) / (10 ** len(raw.partition(".")[2]))
        if not any(percent == (unit == "%") and abs(k - value * scale) <= step / 2 for k, percent in known):
            shown = f"{symbol.strip()}{raw}{unit}"
            if shown not in out:
                out.append(shown)
    return out[:6]
