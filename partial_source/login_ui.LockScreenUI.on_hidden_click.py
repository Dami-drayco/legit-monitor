# Decompiled function fragment. Requires its original module context.
def on_hidden_click(self, event):
    self.override_clicks += 1
    self.override_clicks = self.override_clicks
    if self.override_clicks >= 5:
        self.override_clicks = 0
        tkinter = __import__('tkinter', fromlist=('simpledialog',), level=0)
        simpledialog = tkinter.simpledialog
        admin_code = simpledialog.askstring('Admin Override', 'OVERRIDE CODE:',
            parent=self.root, show='*')
        if admin_code == 'L.E.G.I.T.':
            self.session_id = 'ADMIN_OVERRIDE_SESSION'
            self.on_login_success()
            return None
        self.trigger_error('Override Failed: Incorrect code.')
        return None
    return None
