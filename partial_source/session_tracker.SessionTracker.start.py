# Decompiled function fragment. Requires its original module context.
def start(self, on_change):
    self._on_change = on_change
    self._thread = threading.Thread(target=self._run_message_pump, daemon=True)
    self._thread.start()
    return None
