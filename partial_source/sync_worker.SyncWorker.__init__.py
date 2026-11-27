# Decompiled function fragment. Requires its original module context.
def __init__(self):
    self.db = LocalDatabaseService()
    self.device = DeviceInfoService().get_device_info()
    self._stop_event = threading.Event()
    return None
