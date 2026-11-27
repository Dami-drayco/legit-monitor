# Decompiled function fragment. Requires its original module context.
def trigger_error(self, error_msg):
    self.error_label.configure(text=error_msg)
    self.login_btn.configure(state='normal', text='Sign In', fg_color='#1f6aa5')
    self.shake_card(6)
    return None
