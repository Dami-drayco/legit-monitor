LegitMonitorAgent recovery

This is a partial source recovery from the supplied main.exe, a PyInstaller
application using Python 3.12. The application was inspected without executing it.

Contents
- bytecode/: all eight identified application modules, extracted intact with
  Python 3.12 .pyc headers added. These contain compiled code, not editable source.
- disassembly/: complete recursive Python 3.12 disassembly of these modules.
- partial_source/: 28 decompiled function fragments. Each passed Python's syntax
  compiler. They require their original imports and class/module context.
  Syntax validation does not establish behavioral equivalence.
- decompiler_drafts/: a second decompiler's incomplete module output, saved as
  .py.txt to avoid presenting it as ready-to-run source. Associated error logs
  record unsupported bytecode instructions and incomplete sections.
- recovery_status.json: per-function recovery results, including 16 failures.

Modules
main, active_window_tracker, browser_history_reader, device_info,
local_database, login_ui, session_tracker, sync_worker.

Limitations
This archive is not a complete, verified rebuildable project. Both decompilers
failed on portions of Python 3.12 control flow, especially exception handling.
Remaining functions and module setup require manual reconstruction and review
against the included disassembly. Original comments and formatting are lost.
The supplied executable does not include the external _internal resources, such
as the logo, theme assets, Python DLLs and native dependencies. These remain in
the original installed folder. Windows runtime behavior was not tested.

Observed dependencies include pywin32, psutil, WMI, requests, customtkinter,
opencv-python, Pillow and pyvda. Original requirements and build settings were
not supplied and exact dependency versions are unverified.
