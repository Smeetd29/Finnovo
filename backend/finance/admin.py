from django.contrib import admin

from . import models

for model in (
    models.Profile,
    models.Account,
    models.Category,
    models.Transaction,
    models.Goal,
    models.Customer,
    models.Invoice,
    models.Bill,
    models.Product,
    models.VendorOffer,
    models.Order,
):
    admin.site.register(model)
