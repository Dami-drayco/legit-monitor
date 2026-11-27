# Decompiled function fragment. Requires its original module context.
def _wnd_proc(self, hwnd, msg, wparam, lparam):
    if msg == win32con.WM_QUERYENDSESSION:
        if self._on_change is not None:
            self._on_change(SessionEventType.LOGOFF)
            return 1
        else:
            return 1
    if msg == WM_WTSSESSION_CHANGE:
        event_type = _WTS_REASON_MAP.get(wparam)
        if event_type is not None:
            if self._on_change is not None:
                self._on_change(event_type)
                return 0
            else:
                return 0
        else:
            return 0
    return win32gui.DefWindowProc(hwnd, msg, wparam, lparam)
