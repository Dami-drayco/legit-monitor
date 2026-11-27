# Decompiled function fragment. Requires its original module context.
def _run_message_pump(self):
    wc = win32gui.WNDCLASS()
    wc.lpfnWndProc = self._wnd_proc
    wc.lpszClassName = 'LegitMonitorAgentHiddenWindow'
    wc.hInstance = win32api.GetModuleHandle(None)
    class_atom = win32gui.RegisterClass(wc)
    self._hwnd = win32gui.CreateWindow(class_atom,
        'LegitMonitorAgentHiddenWindow', 0, 0, 0, 0, 0, 0, 0, wc.hInstance, None)
    win32ts.WTSRegisterSessionNotification(self._hwnd, NOTIFY_FOR_THIS_SESSION)
    win32gui.PumpMessages()
    return None
