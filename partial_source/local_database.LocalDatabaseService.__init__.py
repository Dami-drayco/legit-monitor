# Decompiled function fragment. Requires its original module context.
def __init__(self, db_filename):
    db_dir = os.path.join(os.environ.get('PROGRAMDATA', 'C:\\ProgramData'),
        'LegitMonitorAgent')
    os.makedirs(db_dir, exist_ok=True)
    self._db_path = os.path.join(db_dir, db_filename)
    self._initialize()
    return None
