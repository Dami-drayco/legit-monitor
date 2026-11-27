"""Check retry-safe batching for the replacement portal launcher."""

import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import requests
from run_with_portal import PortalClient


def response(status, data):
    result = requests.Response()
    result.status_code = status
    result._content = json.dumps(data).encode()
    return result


class PortalLauncherTests(unittest.TestCase):
    def test_batches_and_combines_acknowledgements(self):
        client = PortalClient("https://portal.example")
        sent = []

        def post(url, *, json, timeout):
            sent.append(json)
            return response(
                200,
                {
                    "success": True,
                    **{
                        "synced_" + key: [row["Id"] for row in rows]
                        for key, rows in json.items()
                    },
                },
            )

        client.session.post = post
        result = client.post(
            "https://portal.example/api/agent/sync",
            json={"session_events": [{"Id": i} for i in range(1, 602)]},
            timeout=10,
        )
        self.assertEqual(
            [len(item["session_events"]) for item in sent], [250, 250, 101]
        )
        self.assertEqual(result.json()["synced_session_events"], list(range(1, 602)))

    def test_partial_batch_failure_is_returned_to_keep_original_queue(self):
        client = PortalClient("https://portal.example")
        client.session.post = Mock(
            side_effect=[
                response(
                    200, {"success": True, "synced_session_events": list(range(250))}
                ),
                response(503, {"success": False, "error": "Unavailable"}),
            ]
        )
        result = client.post(
            "https://portal.example/api/agent/sync",
            json={"session_events": [{"Id": i} for i in range(300)]},
            timeout=10,
        )
        self.assertEqual(result.status_code, 503)
        self.assertFalse(result.json()["success"])

    def test_unexpected_endpoints_are_rejected(self):
        client = PortalClient("https://portal.example")
        client.session.post = Mock()
        with self.assertRaises(ValueError):
            client.post("https://elsewhere.example/api/agent/sync", json={}, timeout=10)
        client.session.post.assert_not_called()


if __name__ == "__main__":
    unittest.main()
