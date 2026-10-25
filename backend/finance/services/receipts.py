from django.db import transaction as db
from django.db.models.signals import pre_delete
from django.dispatch import receiver

from ..models import Transaction


def remove_after_commit(storage, name, *, using=None):
    if name:
        db.on_commit(lambda: storage.delete(name), using=using, robust=True)


@receiver(pre_delete, sender=Transaction)
def remove_transaction_receipt(sender, instance, using, **kwargs):
    # Cascades may have loaded the instance before a concurrent receipt upload.
    name = (
        sender.objects.using(using).select_for_update()
        .filter(pk=instance.pk, user_id=instance.user_id)
        .values_list("receipt", flat=True).first()
    )
    remove_after_commit(sender._meta.get_field("receipt").storage, name, using=using)
