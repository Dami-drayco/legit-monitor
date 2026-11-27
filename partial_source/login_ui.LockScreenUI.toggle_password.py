# Decompiled function fragment. Requires its original module context.
def toggle_password(self):
    if self.password_entry.cget('show') == '*':
        self.password_entry.configure(show='')
        self.eye_btn.configure(text='🙈')
        return None
    self.password_entry.configure(show='*')
    self.eye_btn.configure(text='👁')
    return None
