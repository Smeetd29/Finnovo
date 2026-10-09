from collections import defaultdict
from functools import cached_property
from itertools import batched

from django.db import transaction as db

from ..models import CategoryRule, Transaction


class Categorizer:
    def __init__(self, user):
        self.user = user

    @cached_property
    def rules(self):
        rows = CategoryRule.objects.filter(user=self.user, category__user=self.user)
        return sorted(rows, key=lambda row: -len(row.match_text))

    @cached_property
    def history(self):
        latest = {}
        records = Transaction.objects.filter(user=self.user, is_transfer=False, category__user=self.user)
        for payee, category in records.values_list("payee", "category_id").iterator():
            latest.setdefault(payee.casefold(), category)
        return latest

    def find(self, payee: str):
        normalized = payee.casefold()
        for rule in self.rules:
            if rule.normalized_text in normalized:
                return rule.category_id
        return self.history.get(normalized)


def uncategorized(user):
    return Transaction.objects.filter(user=user, is_transfer=False, category__isnull=True)


@db.atomic
def apply(user):
    missing = uncategorized(user)
    matcher = Categorizer(user)
    groups = defaultdict(list)
    for pk, payee in missing.order_by().values_list("pk", "payee").iterator():
        if (category := matcher.find(payee)) is not None:
            groups[category].append(pk)
    changed = 0
    for category, ids in groups.items():
        for batch in batched(ids, 500):
            changed += missing.filter(pk__in=batch).update(category_id=category)
    return {"changed": changed, "remaining": missing.count()}
