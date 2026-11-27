"""Exercise persistence and sync with temporary data and mocked external APIs."""

from contextlib import redirect_stdout
from datetime import datetime, timezone
import importlib
import io
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import types
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]


class RequestException(Exception):
    pass


class BehaviorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.modules = patch.dict(
            sys.modules,
            {
                "wmi": types.SimpleNamespace(WMI=Mock()),
                "requests": types.SimpleNamespace(
                    post=Mock(),
                    exceptions=types.SimpleNamespace(RequestException=RequestException),
                ),
            },
        )
        cls.modules.start()
        cls.path = patch.object(sys, "path", [str(ROOT), *sys.path])
        cls.path.start()
        cls.device_module = importlib.import_module("device_info")
        cls.database_module = importlib.import_module("local_database")
        cls.browser_module = importlib.import_module("browser_history_reader")
        cls.sync_module = importlib.import_module("sync_worker")

    @classmethod
    def tearDownClass(cls):
        cls.path.stop()
        cls.modules.stop()

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.environment = patch.dict(os.environ, {"PROGRAMDATA": self.temp.name})
        self.environment.start()
        self.addCleanup(self.environment.stop)
        self.db = self.database_module.LocalDatabaseService()
        self.device = self.device_module.DeviceInfo("SERIAL", "Brand", "Model", "Host")
        self.now = datetime(2026, 1, 1, tzinfo=timezone.utc)

    def test_event_round_trip_and_acknowledged_cleanup(self):
        self.db.insert_session_event(42, "user", "AgentStart", self.now, self.device)
        self.db.insert_app_usage_event(
            42, "user", "editor.exe", "Document", self.now, None, self.device
        )
        visit = self.browser_module.BrowserVisitEvent(
            "user", "Chrome", "https://example.org/", "example.org", "Page", self.now
        )
        self.db.insert_browser_visit_event(42, visit, self.device)
        data = self.db.get_unsynced_data()
        self.assertEqual([len(rows) for rows in data.values()], [1, 1, 1])
        self.assertEqual(
            data["session_events"][0]["EventTimeUtc"], self.now.isoformat()
        )
        self.assertIsNone(data["app_usage_events"][0]["EndTimeUtc"])
        self.db.mark_as_synced("SessionEvents", [data["session_events"][0]["Id"]])
        self.db.cleanup_synced_data()
        remaining = self.db.get_unsynced_data()
        self.assertEqual([len(rows) for rows in remaining.values()], [0, 1, 1])
        with self.assertRaises(ValueError):
            self.db.mark_as_synced("unknown_table", [1])

    def test_browser_baseline_new_visits_and_restart(self):
        history = Path(self.temp.name) / "History"
        with sqlite3.connect(history) as conn:
            conn.execute(
                "CREATE TABLE urls (url TEXT, title TEXT, last_visit_time INTEGER)"
            )
            conn.execute(
                "INSERT INTO urls VALUES (?, ?, ?)",
                ("https://old.example/", "Old", 100),
            )
        reader = self.browser_module.BrowserHistoryReader()
        with patch.object(
            self.browser_module, "KNOWN_BROWSERS", {"Chrome": str(history)}
        ), patch.object(
            self.browser_module.tempfile, "gettempdir", return_value=self.temp.name
        ):
            self.assertEqual(reader.get_new_visits("user"), [])
            with sqlite3.connect(history) as conn:
                conn.execute(
                    "INSERT INTO urls VALUES (?, ?, ?)",
                    ("https://new.example/path", None, 200),
                )
            visits = reader.get_new_visits("user")
            self.assertEqual(len(visits), 1)
            self.assertEqual((visits[0].domain, visits[0].title), ("new.example", ""))
            self.assertEqual(reader.get_new_visits("user"), [])
            self.assertEqual(
                self.browser_module.BrowserHistoryReader().get_new_visits("user"), []
            )
        self.assertFalse(
            (Path(self.temp.name) / "legit-monitor-Chrome-history.db").exists()
        )

    def worker(self):
        worker = self.sync_module.SyncWorker.__new__(self.sync_module.SyncWorker)
        worker.db = self.db
        return worker

    def test_sync_preserves_rows_on_network_failure(self):
        self.db.insert_session_event(42, "user", "AgentStart", self.now, self.device)
        with patch.object(
            self.sync_module.requests, "post", side_effect=RequestException("offline")
        ), redirect_stdout(io.StringIO()):
            self.worker().force_sync()
        self.assertEqual(len(self.db.get_unsynced_data()["session_events"]), 1)

    def test_sync_posts_payload_and_deletes_only_acknowledged_rows(self):
        self.db.insert_session_event(42, "user", "AgentStart", self.now, self.device)
        self.db.insert_session_event(42, "user", "Lock", self.now, self.device)
        payload = self.db.get_unsynced_data()
        first_id = payload["session_events"][0]["Id"]
        response = Mock(status_code=200)
        response.json.return_value = {
            "success": True,
            "synced_session_events": [first_id],
        }
        with patch.object(
            self.sync_module.requests, "post", return_value=response
        ) as post, redirect_stdout(io.StringIO()):
            self.worker().force_sync()
            post.assert_called_once_with(
                self.sync_module.PORTAL_SYNC_URL, json=payload, timeout=10
            )
        self.assertEqual(
            [row["EventType"] for row in self.db.get_unsynced_data()["session_events"]],
            ["Lock"],
        )

    def test_empty_sync_does_not_make_request(self):
        with patch.object(self.sync_module.requests, "post") as post:
            self.worker().force_sync()
            post.assert_not_called()


if __name__ == "__main__":
    unittest.main()
