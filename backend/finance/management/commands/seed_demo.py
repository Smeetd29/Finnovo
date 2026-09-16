from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from finance.models import Account
from finance.services import demo


class Command(BaseCommand):
    help = "Fill an existing user's empty account with demo data."

    def add_arguments(self, parser):
        parser.add_argument("email")

    def handle(self, *args, email, **options):
        user = get_user_model().objects.filter(username=email.lower()).first()
        if not user:
            raise CommandError(f"No user {email}. Sign up in the app first.")
        if Account.objects.filter(user=user).exists():
            raise CommandError("That user already has accounts; demo data is only for empty ones.")
        demo.seed(user)
        self.stdout.write(self.style.SUCCESS(f"Demo data added for {email}."))
