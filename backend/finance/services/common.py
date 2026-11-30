from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.utils import timezone

from ..models import Profile

CENT = Decimal("0.01")


def cents(value) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def profile_for(user) -> Profile:
    profile, _ = Profile.objects.get_or_create(
        user=user, defaults={"display_name": user.first_name or user.username.split("@")[0]}
    )
    return profile


def user_zone(user) -> ZoneInfo:
    try:
        return ZoneInfo(profile_for(user).timezone)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


def user_today(user) -> date:
    return timezone.now().astimezone(user_zone(user)).date()


def pct_change(current, previous) -> float | None:
    """None when there is no earlier figure to compare with."""
    if not previous:
        return None
    return round(float((current - previous) / abs(previous) * 100), 1)


def show_money(value, currency: str) -> str:
    """₹12,34,567.00 for rupees; 1,234,567.00 USD for anything else."""
    if currency != "INR":
        return f"{value:,.2f} {currency}"
    whole, paise = f"{abs(value):.2f}".split(".")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return f"{'-' if value < 0 else ''}₹{','.join([*groups, tail])}.{paise}"
