# Decompiled function fragment. Requires its original module context.
def install(self):
    self.hook_id = user32.SetWindowsHookExW(WH_KEYBOARD_LL, self.hook_func,
        kernel32.GetModuleHandleW(None), 0)
    if not self.hook_id:
        print('Failed to install keyboard hook')
        return None
    return None
