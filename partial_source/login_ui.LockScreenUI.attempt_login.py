# Decompiled function fragment. Requires its original module context.
def attempt_login(self):
    email = self.email_entry.get().strip()
    password = self.password_entry.get().strip()
    if email:
        if not password:
            self.trigger_error('Email and Password are required.')
            return None
    else:
        self.trigger_error('Email and Password are required.')
        return None
    self.login_btn.configure(text='⏳ Authenticating...', state='disabled',
        fg_color='#1a252f')
    self.error_label.configure(text='')
    self.root.update_idletasks()
    cap = cv2.VideoCapture(0)
    __temp_6885, __temp_6886 = cap.read()
    ret = __temp_6885
    frame = __temp_6886
    cap.release()
    photo_base64 = ''
    if ret:
        __temp_6889, __temp_6890 = cv2.imencode('.jpg', frame)
        _ = __temp_6889
        buffer = __temp_6890
        photo_base64 = 'data:image/jpeg;base64,' + base64.b64encode(buffer).decode(
            'utf-8')
    else:
        self.trigger_error('Error: Could not capture verification photo.')
        return None
    threading.Thread(target=self.post_login, args=(email, password,
        photo_base64), daemon=True).start()
    return None
