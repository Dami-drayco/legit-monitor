# Decompiled function fragment. Requires its original module context.
def stop(self):
    if self._hwnd:
        win32ts.WTSUnRegisterSessionNotification(self._hwnd)
        win32api.PostMessage(self._hwnd, win32con.WM_QUIT, 0, 0)
        return None
    return None
