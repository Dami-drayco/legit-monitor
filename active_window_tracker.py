"""
Reads which app is currently focused ("foreground window"), using the same
standard Win32 APIs the C# version P/Invoked directly - pywin32 just gives
us friendly wrappers for them. Only reports the app name and window title
text (e.g. "chrome.exe" / "Gmail - Inbox") - never keystrokes, never screen
contents.

Install: pip install pywin32
"""

from dataclasses import dataclass
import psutil
import win32gui
import win32process


@dataclass
class ActiveWindowInfo:
    process_name: str
    window_title: str


class ActiveWindowTracker:
    def get_active_window(self) -> ActiveWindowInfo | None:
        hwnd = win32gui.GetForegroundWindow()
        if not hwnd:
            return None
        title = win32gui.GetWindowText(hwnd)
        process_name = "Unknown"
        try:
            _, pid = win32process.GetWindowThreadProcessId(hwnd)
            process_name = psutil.Process(pid).name()
        except Exception:
            pass
        return ActiveWindowInfo(process_name=process_name, window_title=title)
