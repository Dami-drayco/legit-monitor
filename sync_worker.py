import time
import requests
import threading
from local_database import LocalDatabaseService
from device_info import DeviceInfoService

PORTAL_SYNC_URL = "https://legit-monitor-legitrentalportal.vercel.app/api/agent/sync"
SYNC_INTERVAL_SECONDS = 60


class SyncWorker:

    def __init__(self):
        self.db = LocalDatabaseService()
        self.device = DeviceInfoService().get_device_info()
        self._stop_event = threading.Event()

    def start(self):
        self._thread = threading.Thread(target=self._run_loop, daemon=True)
        self._thread.start()
        print("SyncWorker started.")

    def stop(self):
        self._stop_event.set()

    def force_sync(self):
        try:
            data = self.db.get_unsynced_data()
            has_data = (
                len(data["session_events"]) > 0
                or len(data["app_usage_events"]) > 0
                or len(data["browser_visit_events"]) > 0
            )
            if has_data:
                response = requests.post(PORTAL_SYNC_URL, json=data, timeout=10)
                if response.status_code == 200:
                    result = response.json()
                    if result.get("success"):
                        synced_session_ids = result.get("synced_session_events", [])
                        synced_app_ids = result.get("synced_app_usage_events", [])
                        synced_browser_ids = result.get(
                            "synced_browser_visit_events", []
                        )
                        self.db.mark_as_synced("SessionEvents", synced_session_ids)
                        self.db.mark_as_synced("AppUsageEvents", synced_app_ids)
                        self.db.mark_as_synced("BrowserVisitEvents", synced_browser_ids)
                        self.db.cleanup_synced_data()
                        print(
                            f"Sync successful & Local cleanup complete. Synced {len(synced_session_ids)} "
                            f"session events, {len(synced_app_ids)} app events, {len(synced_browser_ids)} browser events."
                        )
                    else:
                        print(f"Sync failed: {result.get('error')}")
                else:
                    print(f"Sync failed with HTTP {response.status_code}")
        except requests.exceptions.RequestException as e:
            print(f"SyncWorker: Could not reach portal. Details: {e}")
        except Exception as e:
            print(f"SyncWorker error during sync: {e}")

    def _run_loop(self):
        while not self._stop_event.is_set():
            self.force_sync()
            self._stop_event.wait(SYNC_INTERVAL_SECONDS)
