# LegitMonitorAgent

LegitMonitorAgent is a Windows desktop agent for L.E.G.I.T Innovation Hub rental laptops. It requires portal authentication through a full-screen login window, captures a webcam verification photo during sign-in, and then records device activity locally and synchronizes it with the rental portal.

The eight Python modules at the repository root were reconstructed from the supplied Python 3.12 PyInstaller executable. Their compiled instructions, branch destinations, exception handlers, and function signatures match the reference bytecode across 69 code objects after ignoring source-location metadata and no-op instructions. Original source formatting and comments are unavailable.

## Replacement portal

The new frontend and backend live in [`portal/`](portal/README.md). They provide a React dashboard, a local Node.js/SQLite server, owner sign-in, rental-user management, session photos, device records, and activity search. The portal is delivered as source code with local-run instructions.

Use `run_with_portal.py` to connect the recovered Windows agent to the replacement portal. Download `portal-config.json` from the portal's Setup page and place it beside the launcher. It selects the new API endpoints and a separate local event queue for that portal. The original recovered modules remain the reference-verified version described below.

## Application flow

1. Create the local SQLite database and read the device's BIOS serial number, manufacturer, model, and hostname through WMI.
2. Display the authentication window. It covers the primary screen, stays on top, grabs input, and attempts to pin itself to every Windows virtual desktop.
3. On Sign In, trim the email and password, require both fields, and capture one frame from camera index `0`. Encode that frame as a JPEG data URL and submit it with the credentials to the portal.
4. On a successful login response, close the window and use the returned `session_id` for subsequent events. If the session ID is missing or otherwise false, stop the agent.
5. Record `AgentStart`, register Windows session notifications, and start the background sync worker.
6. Poll the foreground application every 5 seconds and browser history every 30 seconds. Store resulting events in SQLite.
7. On a normal Ctrl+C shutdown, record `AgentStop`, unregister session notifications, attempt a final sync, and signal the worker to stop.

Activity events use the Windows username from `getpass.getuser()`. The portal login supplies the session ID. The login email and Windows username can therefore differ.

## What it records

| Data | Behavior |
| --- | --- |
| Device identity | BIOS serial, manufacturer, model, and hostname, cached per `DeviceInfoService` instance |
| Session events | `AgentStart`, `AgentStop`, `Logon`, `Logoff`, `Lock`, and `Unlock` |
| App usage | Foreground process name and window title, with UTC start and end times |
| Browser activity | URL, parsed network location, title, browser name, and UTC last-visit time from Chrome and Edge |
| Login verification | One webcam JPEG sent with each sign-in attempt that reaches the camera step |

A change in either process name or window title closes the preceding app-usage interval. App activity is sampled, so changes between polls can be missed. If there is no foreground window, the current interval stays open. The final interval is not written during shutdown.

Browser monitoring reads only the `Default` profile's `History` database for Chrome and Edge under `%LOCALAPPDATA%`. It copies that database to a temporary file and queries `urls.last_visit_time`. On the first successful check for each browser, it records the newest timestamp as an in-memory baseline and emits no existing history. Subsequent checks return up to 500 URL rows newer than that baseline. The baseline resets when the process restarts.

This query observes the latest visit per URL. Repeated visits to the same URL between checks are not individually reported. Rows sharing a timestamp at the 500-row boundary can also be skipped because the next query uses a strict `>` comparison. Temporary history copies are removed after each attempt. Read errors are swallowed and retried on subsequent checks.

## Authentication window

The interface uses CustomTkinter, a dark blue background, a centered sign-in card, email and password fields, a password visibility toggle, and an error shake animation. It loads `LEGIT LOGO.png`, makes near-black pixels transparent, and places the resized logo in the upper-right corner. Failure to load the logo is logged and the form still appears.

A low-level Windows keyboard hook blocks Alt+Tab, Alt+F4, either Windows key, and Ctrl+Escape while the window is open. Closing the window through its close callback has no effect. These controls do not provide a complete Windows security boundary.

The original admin override is preserved. Clicking the logo five times opens a code prompt. The hardcoded code `L.E.G.I.T.` closes the window with the session ID `ADMIN_OVERRIDE_SESSION`, bypassing portal login and photo capture. That value is then used for activity events. Whether the portal accepts it depends on the external backend.

The camera is read synchronously before the HTTP request starts. There is no camera preview or separate photo confirmation in the recovered interface. Failed capture prevents login. Successful capture is sent in the field named `secret_photo_base64`. The local activity database does not store login passwords or verification images.

## Portal API

The original URLs are preserved in `login_ui.py` and `sync_worker.py`.

### Login

`POST https://legit-monitor-legitrentalportal.vercel.app/api/agent/login`

The JSON body contains `email`, `password`, and `secret_photo_base64`. The photo value has the form `data:image/jpeg;base64,...`. The request timeout is 10 seconds.

The success path requires HTTP 200 and a truthy `success` field. It reads `session_id` from the JSON response. Other JSON responses display their `error` field or `Invalid credentials.`. Invalid JSON displays `Portal crashed (Error 500). Check logs.` regardless of the actual HTTP status. Network exceptions display `Network Error. Cannot connect to server.`. UI updates are scheduled through Tk's `after` callback.

### Activity sync

`POST https://legit-monitor-legitrentalportal.vercel.app/api/agent/sync`

The worker attempts a sync immediately and then waits 60 seconds after each attempt. Empty queues do not produce a request. Each request has a 10-second timeout and sends all currently unsynced rows in three arrays.

```json
{
  "session_events": [],
  "app_usage_events": [],
  "browser_visit_events": []
}
```

Each array element is a SQLite row represented as a JSON object, using the original column names and including `Id` and `Synced`. Device identity is included on every row. The sync call does not add a separate authorization header or token.

An HTTP 200 response with a truthy `success` field may acknowledge local row IDs through `synced_session_events`, `synced_app_usage_events`, and `synced_browser_visit_events`. The agent marks those IDs as synced, deletes all acknowledged rows from the three tables, and runs `VACUUM`. Unacknowledged rows remain available for another attempt. Network failures and unsuccessful responses retain queued rows.

The portal server and its database are separate from this executable and are absent from this repository. Live API availability and compatibility have not been verified.

## Local storage

The database is stored at `%PROGRAMDATA%\LegitMonitorAgent\legit-monitor-local.db`, with `C:\ProgramData` as the fallback directory. Each operation opens its own connection and closes it in a `finally` block. Writes commit before returning.

All three tables contain `Id`, `SessionId`, `DeviceSerial`, `DeviceBrand`, `DeviceModel`, `Hostname`, `Username`, and `Synced`. Additional columns are listed below.

| Table | Additional columns |
| --- | --- |
| `SessionEvents` | `EventType`, `EventTimeUtc` |
| `AppUsageEvents` | `AppName`, `WindowTitle`, `StartTimeUtc`, `EndTimeUtc` |
| `BrowserVisitEvents` | `Browser`, `Url`, `Domain`, `Title`, `VisitTimeUtc` |

Timestamps use Python's ISO 8601 formatting with a UTC offset. `EndTimeUtc` may be null. `SessionId` has SQLite INTEGER affinity, although the original override path supplies a string. The schema creates an index on browser visit time and uses `CREATE TABLE IF NOT EXISTS`. It contains no migration mechanism for incompatible older schemas.

## Run from source

Use Windows and 64-bit Python 3.12. The Windows APIs and WMI imports are required for the application. Dependency versions in the original build were unavailable, so `requirements.txt` lists the required packages without claiming exact version compatibility.

From the repository directory in PowerShell, create an environment and install dependencies.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Copy the logo from the supplied local build to the repository root to restore its appearance and clickable override area.

```powershell
Copy-Item -LiteralPath "C:\Users\L_E_G_I_T HUB\Documents\LegitMonitorAgent\main\_internal\LEGIT LOGO.png" -Destination ".\LEGIT LOGO.png"
.\.venv\Scripts\python.exe main.py
```

The logo was listed in the full build but was absent from the executable-only upload. Source-mode resource lookup uses the current working directory. Run the command from the repository root. The application needs a working camera for portal sign-in, access to its configured portal, and permission to write the ProgramData database.

The executable's original logging behavior is retained. When frozen with PyInstaller, it opens `agent_out.log` and `agent_err.log` in the current working directory in write mode. Its exception hook writes `agent_crash.log`. Source-mode logs appear in the console.

## Build a Windows executable

Run these commands on Windows after installing the runtime dependencies and copying the logo.

```powershell
.\.venv\Scripts\python.exe -m pip install pyinstaller
.\.venv\Scripts\python.exe -m PyInstaller --onedir --windowed --name main --collect-all customtkinter --add-data "LEGIT LOGO.png;." main.py
```

The expected output is `dist\main\main.exe` with its dependency folder. This is a reconstructed build recipe. The original `.spec` file, dependency pins, executable metadata, and installer settings were unavailable. The Windows build command has not been executed in this Linux recovery environment.

Automatic startup installation is not implemented in these recovered modules. No scheduled-task, service, or registry installation code was found in them.

## Verification

Run the tests with Python 3.12 from the repository root.

```powershell
py -3.12 -m unittest discover -s tests -v
```

Nine monitor tests pass in the recovery environment, including three tests for the replacement-portal launcher. The bytecode comparison recursively checks all 69 code objects in the eight modules, including module setup, classes, methods, nested callbacks, jump destinations, exception ranges, and function signatures. It compiles the reconstructed source and compares it with the preserved reference without executing the reference application.

The other tests use temporary SQLite databases, synthetic browser history, and mocked network calls. They cover event serialization, acknowledged-row cleanup, browser baseline and restart behavior, offline retention, sync payloads, and empty queues.

Native Windows message delivery, keyboard hooks, virtual desktop pinning, webcam access, visual rendering, the live portal, and executable packaging remain unverified. Matching Python instructions provides strong evidence of reconstruction fidelity, while those integrations still depend on the runtime environment and package versions.

## Source and recovery evidence

| File | Responsibility |
| --- | --- |
| `main.py` | Authentication, event-loop coordination, polling, and shutdown |
| `login_ui.py` | Login window, camera capture, keyboard hook, and portal login |
| `device_info.py` | WMI device identity |
| `active_window_tracker.py` | Foreground process and window title |
| `browser_history_reader.py` | Chrome and Edge history polling |
| `session_tracker.py` | Win32 session-notification message pump |
| `local_database.py` | SQLite schema, writes, queue retrieval, and cleanup |
| `sync_worker.py` | Background portal synchronization |

`bytecode/` and `disassembly/` preserve the original recovery evidence. `partial_source/`, `decompiler_drafts/`, `recovery_status.json`, and `RECOVERY.txt` document the earlier incomplete automated recovery. Their partial-recovery status describes that earlier stage. The root Python modules are the subsequent reconstruction validated by the tests.

The original behavior also permits overlapping final and background sync attempts, does not join the worker on shutdown, and continues monitoring through Windows lock/unlock events. Those events are logged without opening another authentication window. These characteristics are retained for fidelity and should be considered when evaluating the application for deployment.
