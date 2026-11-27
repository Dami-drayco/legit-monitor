"""
Windows only delivers session change notifications (logon/logoff/lock/
unlock) to code that's actively pumping window messages - a plain background
thread doesn't get them for free. This mirrors exactly what the C# version
did with a hidden WinForms message pump: we create an invisible window on
its own dedicated thread purely to receive WM_WTSSESSION_CHANGE messages,
and forward them out through a plain Python callback. No UI is ever shown.

Install: pip install pywin32
"""

import threading
from enum import Enum
from typing import Callable
import win32api
import win32con
import win32gui
import win32ts

WM_WTSSESSION_CHANGE = 689
NOTIFY_FOR_THIS_SESSION = 0


class SessionEventType(Enum):
    LOGON = "Logon"
    LOGOFF = "Logoff"
    LOCK = "Lock"
    UNLOCK = "Unlock"
    AGENT_START = "AgentStart"
    AGENT_STOP = "AgentStop"


WTS_SESSION_LOGON = 5
WTS_SESSION_LOGOFF = 6
WTS_SESSION_LOCK = 7
WTS_SESSION_UNLOCK = 8
_WTS_REASON_MAP = {
    WTS_SESSION_LOGON: SessionEventType.LOGON,
    WTS_SESSION_LOGOFF: SessionEventType.LOGOFF,
    WTS_SESSION_LOCK: SessionEventType.LOCK,
    WTS_SESSION_UNLOCK: SessionEventType.UNLOCK,
}


class SessionTracker:

    def __init__(self):
        self._on_change = None
        self._thread = None
        self._hwnd = None

    def start(self, on_change: Callable[[SessionEventType], None]) -> None:
        self._on_change = on_change
        self._thread = threading.Thread(target=self._run_message_pump, daemon=True)
        self._thread.start()

    def _run_message_pump(self) -> None:
        wc = win32gui.WNDCLASS()
        wc.lpfnWndProc = self._wnd_proc
        wc.lpszClassName = "LegitMonitorAgentHiddenWindow"
        wc.hInstance = win32api.GetModuleHandle(None)
        class_atom = win32gui.RegisterClass(wc)
        self._hwnd = win32gui.CreateWindow(
            class_atom,
            "LegitMonitorAgentHiddenWindow",
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            wc.hInstance,
            None,
        )
        win32ts.WTSRegisterSessionNotification(self._hwnd, NOTIFY_FOR_THIS_SESSION)
        win32gui.PumpMessages()

    def _wnd_proc(self, hwnd, msg, wparam, lparam):
        if msg == win32con.WM_QUERYENDSESSION:
            if self._on_change is not None:
                self._on_change(SessionEventType.LOGOFF)
            return 1
        if msg == WM_WTSSESSION_CHANGE:
            event_type = _WTS_REASON_MAP.get(wparam)
            if event_type is not None and self._on_change is not None:
                self._on_change(event_type)
            return 0
        return win32gui.DefWindowProc(hwnd, msg, wparam, lparam)

    def stop(self) -> None:
        if self._hwnd:
            win32ts.WTSUnRegisterSessionNotification(self._hwnd)
            win32api.PostMessage(self._hwnd, win32con.WM_QUIT, 0, 0)
            return None
