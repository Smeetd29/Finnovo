from decimal import Decimal

from rest_framework.renderers import JSONRenderer
from rest_framework.utils.encoders import JSONEncoder


class NumberEncoder(JSONEncoder):
    """Reports return plain dicts; send their money as numbers like the serializers do."""

    def default(self, obj):
        return float(obj) if isinstance(obj, Decimal) else super().default(obj)


class NumberJSONRenderer(JSONRenderer):
    encoder_class = NumberEncoder
