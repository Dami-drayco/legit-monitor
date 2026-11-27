# Decompiled function fragment. Requires its original module context.
def on_login_success(self):
    if hasattr(self, 'keyboard_hook'):
        if self.keyboard_hook:
            self.keyboard_hook.uninstall()
            self.root.destroy()
            return None
        else:
            self.root.destroy()
            return None
    else:
        self.root.destroy()
        return None
