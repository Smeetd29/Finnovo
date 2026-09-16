from rest_framework.authentication import SessionAuthentication


class CsrfSessionAuthentication(SessionAuthentication):
    """Session auth that answers 401 (not 403) when signed out, so the web app
    can tell "please sign in" from "not allowed"."""

    def authenticate_header(self, request):
        return "Session"
