# Decompiled function fragment. Requires its original module context.
def low_level_keyboard_handler(self, nCode, wParam, lParam):
    if nCode == 0:
        kb = ctypes.cast(lParam, ctypes.POINTER(KBDLLHOOKSTRUCT)).contents
        vk = kb.vkCode
        if vk == VK_TAB:
            if user32.GetAsyncKeyState(VK_MENU) & 32768:
                return 1
        if vk == VK_F4:
            if user32.GetAsyncKeyState(VK_MENU) & 32768:
                return 1
        if vk in (VK_LWIN, VK_RWIN):
            return 1
        if vk == VK_ESCAPE:
            if user32.GetAsyncKeyState(VK_CONTROL) & 32768:
                return 1
    return user32.CallNextHookEx(self.hook_id, nCode, wParam, lParam)
