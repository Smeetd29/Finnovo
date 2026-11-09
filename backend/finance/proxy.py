from ipaddress import ip_address

from django.conf import settings
from rest_framework.throttling import ScopedRateThrottle


CLIENT_IP = "HTTP_X_FINOVO_CLIENT_IP"


class TrustedProxyHeaders:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.META.get("REMOTE_ADDR") not in settings.TRUSTED_PROXY_IPS:
            request.META.pop("HTTP_X_FORWARDED_PROTO", None)
            request.META.pop(CLIENT_IP, None)
        return self.get_response(request)


class VisitorRateThrottle(ScopedRateThrottle):
    def get_ident(self, request):
        # The public reverse proxy overwrites this header before Next forwards it.
        forwarded = request.META.get(CLIENT_IP)
        if forwarded and request.META.get("REMOTE_ADDR") in settings.TRUSTED_PROXY_IPS:
            try:
                return str(ip_address(forwarded))
            except ValueError:
                pass
        return request.META.get("REMOTE_ADDR")
