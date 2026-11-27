# Decompiled function fragment. Requires its original module context.
def uninstall(self):
    if self.hook_id:
        user32.UnhookWindowsHookEx(self.hook_id)
        self.hook_id = None
        return None
    return None
