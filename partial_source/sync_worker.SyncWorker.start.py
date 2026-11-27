# Decompiled function fragment. Requires its original module context.
def start(self):
    self._thread = threading.Thread(target=self._run_loop, daemon=True)
    self._thread.start()
    print('SyncWorker started.')
    return None
