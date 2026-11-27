# Decompiled function fragment. Requires its original module context.
def _connect(self):
    return sqlite3.connect(self._db_path)
