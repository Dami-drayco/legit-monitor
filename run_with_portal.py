"""Launch the recovered monitor against the replacement rental portal."""

import hashlib
import json as jsonlib
import os
from pathlib import Path
from urllib.parse import urlparse

import requests


class PortalClient:
    """Split queued events into retry-safe portal requests."""

    exceptions = requests.exceptions

    def __init__(self, origin):
        self.origin = origin
        self.session = requests.Session()

    def post(self, url, *, json, timeout):
        if url not in (
            self.origin + "/api/agent/login",
            self.origin + "/api/agent/sync",
        ):
            raise ValueError("Unexpected portal endpoint")
        if url.endswith("/login"):
            return self.session.post(url, json=json, timeout=timeout)
        keys = ("session_events", "app_usage_events", "browser_visit_events")
        result = {"success": True, **{f"synced_{key}": [] for key in keys}}
        size = max((len(json.get(key, [])) for key in keys), default=0)
        for offset in range(0, size, 250):
            batch = {key: json.get(key, [])[offset : offset + 250] for key in keys}
            response = self.session.post(url, json=batch, timeout=timeout)
            if response.status_code != 200:
                return response
            data = response.json()
            if not data.get("success"):
                return response
            for key in keys:
                result[f"synced_{key}"].extend(data.get(f"synced_{key}", []))
        response = requests.Response()
        response.status_code = 200
        response.headers["Content-Type"] = "application/json"
        response._content = jsonlib.dumps(result).encode("utf-8")
        return response


def run():
    path = Path(__file__).with_name("portal-config.json")
    config = jsonlib.loads(path.read_text()) if path.exists() else {}
    origin = os.environ.get("LEGIT_PORTAL_URL", config.get("portal_url", "")).rstrip(
        "/"
    )
    parsed = urlparse(origin)
    local_http = parsed.scheme == "http" and parsed.hostname in (
        "localhost",
        "127.0.0.1",
        "::1",
    )
    if (
        (parsed.scheme != "https" and not local_http)
        or not parsed.netloc
        or parsed.path
        or parsed.query
        or parsed.fragment
        or parsed.username
    ):
        raise SystemExit(
            "Set LEGIT_PORTAL_URL to an HTTPS origin or download portal-config.json from Setup."
        )

    import main
    import login_ui
    import sync_worker
    from local_database import LocalDatabaseService

    portal_key = hashlib.sha256(origin.encode("utf-8")).hexdigest()[:12]

    class PortalDatabase(LocalDatabaseService):
        def __init__(self):
            super().__init__(f"legit-monitor-{portal_key}.db")

    # Separate queues ensure event IDs and session IDs belong to this portal.
    main.LocalDatabaseService = PortalDatabase
    sync_worker.LocalDatabaseService = PortalDatabase
    login_ui.API_URL = origin + "/api/agent/login"
    sync_worker.PORTAL_SYNC_URL = origin + "/api/agent/sync"
    client = PortalClient(origin)
    login_ui.requests = client
    sync_worker.requests = client
    main.main()


if __name__ == "__main__":
    run()
