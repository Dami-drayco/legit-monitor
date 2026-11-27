"""
Every write here lands in a local SQLite file first - this is what keeps the
agent working even if the laptop has no internet at that moment. A separate
sync process (built when the central portal's bridge/API exists) will read
the Synced = 0 rows, push them to the API, and mark them synced.
"""

import os
import sqlite3
from datetime import datetime
from device_info import DeviceInfo


class LocalDatabaseService:
    def __init__(self, db_filename: str = "legit-monitor-local.db"):
        db_dir = os.path.join(
            os.environ.get("PROGRAMDATA", "C:\\ProgramData"), "LegitMonitorAgent"
        )
        os.makedirs(db_dir, exist_ok=True)
        self._db_path = os.path.join(db_dir, db_filename)
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        return sqlite3.connect(self._db_path)

    def _initialize(self) -> None:
        conn = self._connect()
        try:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS SessionEvents (
                    Id INTEGER PRIMARY KEY AUTOINCREMENT,
                    SessionId INTEGER NOT NULL,
                    DeviceSerial TEXT NOT NULL,
                    DeviceBrand TEXT NOT NULL,
                    DeviceModel TEXT NOT NULL,
                    Hostname TEXT NOT NULL,
                    Username TEXT NOT NULL,
                    EventType TEXT NOT NULL,
                    EventTimeUtc TEXT NOT NULL,
                    Synced INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS AppUsageEvents (
                    Id INTEGER PRIMARY KEY AUTOINCREMENT,
                    SessionId INTEGER NOT NULL,
                    DeviceSerial TEXT NOT NULL,
                    DeviceBrand TEXT NOT NULL,
                    DeviceModel TEXT NOT NULL,
                    Hostname TEXT NOT NULL,
                    Username TEXT NOT NULL,
                    AppName TEXT NOT NULL,
                    WindowTitle TEXT NOT NULL,
                    StartTimeUtc TEXT NOT NULL,
                    EndTimeUtc TEXT,
                    Synced INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS BrowserVisitEvents (
                    Id INTEGER PRIMARY KEY AUTOINCREMENT,
                    SessionId INTEGER NOT NULL,
                    DeviceSerial TEXT NOT NULL,
                    DeviceBrand TEXT NOT NULL,
                    DeviceModel TEXT NOT NULL,
                    Hostname TEXT NOT NULL,
                    Username TEXT NOT NULL,
                    Browser TEXT NOT NULL,
                    Url TEXT NOT NULL,
                    Domain TEXT NOT NULL,
                    Title TEXT NOT NULL,
                    VisitTimeUtc TEXT NOT NULL,
                    Synced INTEGER NOT NULL DEFAULT 0
                );

                CREATE INDEX IF NOT EXISTS idx_browser_visittime ON BrowserVisitEvents(VisitTimeUtc);
                """)
            conn.commit()
        finally:
            conn.close()

    def insert_session_event(
        self,
        session_id: int,
        username: str,
        event_type: str,
        event_time_utc: datetime,
        device: DeviceInfo,
    ) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT INTO SessionEvents
                    (SessionId, DeviceSerial, DeviceBrand, DeviceModel, Hostname, Username, EventType, EventTimeUtc)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    session_id,
                    device.serial_number,
                    device.manufacturer,
                    device.model,
                    device.hostname,
                    username,
                    event_type,
                    event_time_utc.isoformat(),
                ),
            )
            conn.commit()
        finally:
            conn.close()

    def insert_app_usage_event(
        self,
        session_id: int,
        username: str,
        app_name: str,
        window_title: str,
        start_time_utc: datetime,
        end_time_utc: datetime | None,
        device: DeviceInfo,
    ) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT INTO AppUsageEvents
                    (SessionId, DeviceSerial, DeviceBrand, DeviceModel, Hostname, Username, AppName, WindowTitle, StartTimeUtc, EndTimeUtc)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    session_id,
                    device.serial_number,
                    device.manufacturer,
                    device.model,
                    device.hostname,
                    username,
                    app_name,
                    window_title,
                    start_time_utc.isoformat(),
                    end_time_utc.isoformat() if end_time_utc else None,
                ),
            )
            conn.commit()
        finally:
            conn.close()

    def insert_browser_visit_event(
        self, session_id: int, visit, device: DeviceInfo
    ) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT INTO BrowserVisitEvents
                    (SessionId, DeviceSerial, DeviceBrand, DeviceModel, Hostname, Username, Browser, Url, Domain, Title, VisitTimeUtc)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    session_id,
                    device.serial_number,
                    device.manufacturer,
                    device.model,
                    device.hostname,
                    visit.username,
                    visit.browser,
                    visit.url,
                    visit.domain,
                    visit.title,
                    visit.visit_time_utc.isoformat(),
                ),
            )
            conn.commit()
        finally:
            conn.close()

    def get_unsynced_data(self) -> dict:
        conn = self._connect()
        conn.row_factory = sqlite3.Row
        try:
            session_events = [
                dict(row)
                for row in conn.execute(
                    "SELECT * FROM SessionEvents WHERE Synced = 0"
                ).fetchall()
            ]
            app_usage_events = [
                dict(row)
                for row in conn.execute(
                    "SELECT * FROM AppUsageEvents WHERE Synced = 0"
                ).fetchall()
            ]
            browser_visit_events = [
                dict(row)
                for row in conn.execute(
                    "SELECT * FROM BrowserVisitEvents WHERE Synced = 0"
                ).fetchall()
            ]
            return {
                "session_events": session_events,
                "app_usage_events": app_usage_events,
                "browser_visit_events": browser_visit_events,
            }
        finally:
            conn.close()

    def mark_as_synced(self, table_name: str, ids: list[int]) -> None:
        if not ids:
            return
        allowed_tables = {"SessionEvents", "AppUsageEvents", "BrowserVisitEvents"}
        if table_name not in allowed_tables:
            raise ValueError("Invalid table name")
        conn = self._connect()
        try:
            placeholders = ",".join("?" * len(ids))
            conn.execute(
                f"UPDATE {table_name} SET Synced = 1 WHERE Id IN ({placeholders})", ids
            )
            conn.commit()
        finally:
            conn.close()

    def cleanup_synced_data(self) -> None:
        """Delete acknowledged events and reclaim SQLite disk space."""
        conn = self._connect()
        try:
            conn.execute("DELETE FROM SessionEvents WHERE Synced = 1")
            conn.execute("DELETE FROM AppUsageEvents WHERE Synced = 1")
            conn.execute("DELETE FROM BrowserVisitEvents WHERE Synced = 1")
            conn.commit()
            conn.execute("VACUUM")
        finally:
            conn.close()
