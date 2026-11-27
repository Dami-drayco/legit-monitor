# Decompiled function fragment. Requires its original module context.
def stop(self):
    self._stop_event.set()
    return None
