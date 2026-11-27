"""
Chrome and Edge keep their own "History" SQLite file with every visited URL,
page title, and timestamp - more accurate than guessing a domain from a
window title bar. The file is locked while the browser is open, so we copy
it first (Chrome opens it in a share-friendly mode, so a copy works even
while the browser is running) and read from the copy. We never touch saved
passwords, cookies, or form data - only the history table.

IMPORTANT - first-run behaviour: on the very first check for each browser,
we only record the current "high water mark" and do NOT log existing
history as new activity. Otherwise, on a shared rental laptop, the agent
would blame today's user for months of browsing done by previous renters.
This mirrors a real bug we caught and fixed in the C# version - keep this
behaviour, don't "simplify" it away.
"""

import os
import shutil
import sqlite3
import tempfile
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

CHROME_EPOCH = datetime(1601, 1, 1, tzinfo=timezone.utc)
KNOWN_BROWSERS = {
    "Chrome": os.path.join(
        os.environ.get("LOCALAPPDATA", ""),
        "Google",
        "Chrome",
        "User Data",
        "Default",
        "History",
    ),
    "Edge": os.path.join(
        os.environ.get("LOCALAPPDATA", ""),
        "Microsoft",
        "Edge",
        "User Data",
        "Default",
        "History",
    ),
}


@dataclass
class BrowserVisitEvent:
    username: str
    browser: str
    url: str
    domain: str
    title: str
    visit_time_utc: datetime


class BrowserHistoryReader:
    def __init__(self):
        self._last_seen_visit_time = {}
        self._initialized_browsers = set()

    def get_new_visits(self, username: str) -> list[BrowserVisitEvent]:
        results = []
        for browser, history_path in KNOWN_BROWSERS.items():
            if not os.path.exists(history_path):
                continue
            temp_copy = os.path.join(
                tempfile.gettempdir(), f"legit-monitor-{browser}-history.db"
            )
            try:
                shutil.copyfile(history_path, temp_copy)
                last_seen = self._last_seen_visit_time.get(browser, 0)
                is_first_check = browser not in self._initialized_browsers
                max_seen_this_pass = last_seen
                conn = sqlite3.connect(f"file:{temp_copy}?mode=ro", uri=True)
                try:
                    if is_first_check:
                        cursor = conn.execute("SELECT MAX(last_visit_time) FROM urls")
                        row = cursor.fetchone()
                        if row and row[0]:
                            max_seen_this_pass = row[0]
                    else:
                        cursor = conn.execute(
                            """
                            SELECT url, title, last_visit_time
                            FROM urls
                            WHERE last_visit_time > ?
                            ORDER BY last_visit_time ASC
                            LIMIT 500
                            """,
                            (last_seen,),
                        )
                        for url, title, visit_time_raw in cursor:
                            if visit_time_raw > max_seen_this_pass:
                                max_seen_this_pass = visit_time_raw
                            try:
                                domain = urlparse(url).netloc
                            except Exception:
                                domain = "unknown"
                            visit_time_utc = CHROME_EPOCH + timedelta(
                                microseconds=visit_time_raw
                            )
                            results.append(
                                BrowserVisitEvent(
                                    username=username,
                                    browser=browser,
                                    url=url,
                                    domain=domain,
                                    title=title or "",
                                    visit_time_utc=visit_time_utc,
                                )
                            )
                finally:
                    conn.close()
                self._last_seen_visit_time[browser] = max_seen_this_pass
                self._initialized_browsers.add(browser)
            except Exception:
                pass
            finally:
                if os.path.exists(temp_copy):
                    try:
                        os.remove(temp_copy)
                    except OSError:
                        pass
        return results
