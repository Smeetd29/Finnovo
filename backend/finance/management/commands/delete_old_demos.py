from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone


class Command(BaseCommand):
    help = "Delete demo accounts and their files after a given age in days."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=7)

    def handle(self, *args, days, **options):
        if days < 1:
            raise CommandError("Use a positive number of days.")
        try:
            before = timezone.now() - timedelta(days=days)
        except OverflowError as exc:
            raise CommandError("That age is out of range.") from exc
        old = get_user_model().objects.filter(profile__is_demo=True, date_joined__lt=before)
        ids = list(old.order_by("pk").values_list("pk", flat=True))
        removed = 0
        for pk in ids:
            with transaction.atomic():
                user = old.select_for_update(of=("self",)).filter(pk=pk).first()
                if user:
                    user.delete()
                    removed += 1
        self.stdout.write(f"Deleted {removed} demo account{'s' if removed != 1 else ''}.")
