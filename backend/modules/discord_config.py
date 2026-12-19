"""Shared by the server and the deployment preflight. Standard library only."""
import json
import os
import re
from urllib.parse import urlsplit

DISCORD_ID = r"^[1-9][0-9]{16,19}$"


def discord_settings(saved, env=os.environ):
    settings = json.loads(saved) if saved is not None else {
        "client_id": env.get("MARCHITECT_DISCORD_CLIENT_ID", ""),
        "admin_id": env.get("MARCHITECT_DISCORD_ADMIN_ID", ""),
        "redirect_uri": env.get("MARCHITECT_PUBLIC_ORIGIN", "").rstrip("/") + "/discord/callback",
    }
    if not all(re.fullmatch(DISCORD_ID, settings.get(key, "")) for key in ("client_id", "admin_id")):
        raise ValueError("Set MARCHITECT_DISCORD_CLIENT_ID and MARCHITECT_DISCORD_ADMIN_ID")
    url = urlsplit(settings["redirect_uri"])
    local = url.hostname in {"localhost", "127.0.0.1", "::1"}
    if (not url.hostname or url.username is not None or url.password is not None
            or url.path != "/discord/callback" or url.query or url.fragment
            or url.port == 0 or (url.scheme != "https" and not (local and url.scheme == "http"))
            or settings["redirect_uri"] != f"{url.scheme}://{url.netloc}/discord/callback"
            or any(c.isspace() for c in url.netloc)):
        raise ValueError("Set MARCHITECT_PUBLIC_ORIGIN to the HTTPS origin or local development URL")
    return settings
