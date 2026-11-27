# Decompiled function fragment. Requires its original module context.
def log_exception(exc_type, exc_value, exc_traceback):
    with open('agent_crash.log', 'w') as __temp_2:
        f = __temp_2
        traceback.print_exception(exc_type, exc_value, exc_traceback, file=f)
        return None
