"""
LegitMonitorAgent (Python edition)

Run as a normal console app first to confirm it behaves correctly:
    pip install -r requirements.txt
    python main.py

Watch the printed log lines and check legit-monitor-local.db (under
%PROGRAMDATA%\\LegitMonitorAgent\\) with a SQLite viewer to confirm the three
tables are filling up as expected before installing this to run
automatically on every hub laptop (see README.md for that step).
"""

import getpass
import time
import sys
import os
from datetime import datetime, timezone

if getattr(sys, "frozen", False):
    sys.stdout = open("agent_out.log", "w")
    sys.stderr = open("agent_err.log", "w")
    import traceback

    def log_exception(exc_type, exc_value, exc_traceback):
        with open("agent_crash.log", "w") as f:
            traceback.print_exception(exc_type, exc_value, exc_traceback, file=f)

    sys.excepthook = log_exception
from active_window_tracker import ActiveWindowInfo, ActiveWindowTracker
from browser_history_reader import BrowserHistoryReader
from device_info import DeviceInfoService
from local_database import LocalDatabaseService
from sync_worker import SyncWorker
from session_tracker import SessionEventType, SessionTracker

APP_POLLING_INTERVAL_SECONDS = 5
BROWSER_CHECK_INTERVAL_SECONDS = 30


def current_username() -> str:
    return getpass.getuser()


def main() -> None:
    device_service = DeviceInfoService()
    db = LocalDatabaseService()
    window_tracker = ActiveWindowTracker()
    browser_reader = BrowserHistoryReader()
    device = device_service.get_device_info()
    print(
        f"LegitMonitorAgent starting on {device.manufacturer} {device.model} "
        f"(Serial: {device.serial_number}, Host: {device.hostname})"
    )
    from login_ui import show_lock_screen

    session_id = show_lock_screen()
    if not session_id:
        print("Authentication failed or cancelled. Agent stopping.")
        return
    print(f"Authentication successful! Tracking for Session ID: {session_id}")
    sync_worker = SyncWorker()
    db.insert_session_event(
        session_id,
        current_username(),
        SessionEventType.AGENT_START.value,
        datetime.now(timezone.utc),
        device,
    )
    session_tracker = SessionTracker()
    session_tracker.start(
        lambda evt: db.insert_session_event(
            session_id,
            current_username(),
            evt.value,
            datetime.now(timezone.utc),
            device,
        )
    )
    sync_worker.start()
    current_app: ActiveWindowInfo | None = None
    current_app_start_utc: datetime | None = None
    last_browser_check_utc = datetime.min.replace(tzinfo=timezone.utc)
    try:
        while True:
            try:
                active = window_tracker.get_active_window()
                if active is not None:
                    app_changed = (
                        current_app is None
                        or current_app.process_name != active.process_name
                        or current_app.window_title != active.window_title
                    )
                    if app_changed:
                        if current_app is not None:
                            db.insert_app_usage_event(
                                session_id,
                                current_username(),
                                current_app.process_name,
                                current_app.window_title,
                                current_app_start_utc,
                                datetime.now(timezone.utc),
                                device,
                            )
                        current_app = active
                        current_app_start_utc = datetime.now(timezone.utc)
                now = datetime.now(timezone.utc)
                if (
                    now - last_browser_check_utc
                ).total_seconds() >= BROWSER_CHECK_INTERVAL_SECONDS:
                    new_visits = browser_reader.get_new_visits(current_username())
                    for visit in new_visits:
                        db.insert_browser_visit_event(session_id, visit, device)
                    last_browser_check_utc = now
            except Exception as ex:
                print(f"Error during monitoring tick: {ex}")
            time.sleep(APP_POLLING_INTERVAL_SECONDS)
    except KeyboardInterrupt:
        pass
    finally:
        db.insert_session_event(
            session_id,
            current_username(),
            SessionEventType.AGENT_STOP.value,
            datetime.now(timezone.utc),
            device,
        )
        session_tracker.stop()
        sync_worker.force_sync()
        sync_worker.stop()
        print("LegitMonitorAgent stopped.")


if __name__ == "__main__":
    main()
