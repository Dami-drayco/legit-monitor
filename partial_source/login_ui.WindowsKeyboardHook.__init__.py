# Decompiled function fragment. Requires its original module context.
def __init__(self):
    self.hook_id = None
    self.hook_func = HOOKPROC(self.low_level_keyboard_handler)
    return None
