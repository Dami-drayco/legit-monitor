# Legit Rental Hub

A replacement portal for LegitMonitorAgent, with a React frontend and a Node.js backend. It includes owner sign-in, rental-user accounts, device records, session verification photos, activity search, and the monitor agent's login and sync APIs.

This project is delivered as source code. The local server binds to `127.0.0.1`, and the application has not been published. Original portal users and historical data were unavailable and have not been imported.

## Run locally

Install Node.js 24 or later. From the repository root, run the following in PowerShell.

```powershell
cd portal
npm ci
Copy-Item .env.example .env
```

Edit `.env` with your owner email and a unique password of at least 12 characters. The server rejects the example password. The `.env` file is ignored by Git.

```powershell
npm run build
npm start
```

Open `http://127.0.0.1:3000` and sign in with those owner credentials. The server creates its SQLite database and applies schema migrations automatically. Browser sessions expire after eight hours and are cleared when the server restarts.

The frontend build is required before starting. After editing frontend code, run `npm run build` again. Restart the backend after server changes.

## Forgot password

The owner sign-in page includes **Forgot password?**. Owners and rental users can also open `/auth/forgot-password`, select their account type, and enter their registered email. Rental users still sign in to the monitor agent after resetting their password.

To enable delivery, configure these ignored `.env` settings and restart the server:

```dotenv
RESEND_API_KEY=your-resend-api-key
EMAIL_FROM=Legit Rental Hub <recovery@your-verified-domain.com>
```

Use a Resend account with a verified sender/domain and permission to send to your users. No emails are sent during automated tests. Without these settings the form explains that recovery is unavailable; it never displays reset tokens. Delivery errors are logged without including links, email addresses, or provider credentials. Check your provider dashboard if delivery fails.

Links expire after 30 minutes and can be used once. Passwords must contain 12–256 characters and match the confirmation field. Successful resets invalidate other reset links and existing account sessions. Disabled rental accounts cannot reset their password. Requests are limited per IP and account, and responses do not reveal whether an account exists.

This local-only server sends links to `http://127.0.0.1:PORT`. Open them **on the computer running the portal**. Remote self-service requires a reachable HTTPS deployment and gateway configuration, which has not been set up. The application remains unhosted.

Owner password changes are saved in `data/portal.db` and survive restarts. `ADMIN_PASSWORD` is only the initial password for a new owner email. Keep the database backed up. If email is unavailable, rental users can ask the owner to reset their password through Users.

## Connect a monitor agent

1. Create a rental user through the Users page. These credentials are separate from the portal owner's credentials.
2. Open Setup and download `portal-config.json`.
3. Save that file beside `run_with_portal.py` in the repository root on the Windows laptop running the agent.
4. Install the monitor dependencies from the root `requirements.txt` and run `python run_with_portal.py`.

The local default supports an agent running on the same Windows computer as the portal. A different laptop needs a reachable HTTPS portal address and a suitable authenticated server deployment, which is outside this local-only setup. `127.0.0.1` always refers to the machine where the agent runs.

The launcher accepts `LEGIT_PORTAL_URL` as an override. HTTPS is required except for loopback development addresses. It uses a separate SQLite queue per portal origin and sends batches of 250 events per category. The recovered agent's original hardcoded URLs and bytecode-comparison tests are preserved.

The original admin-override string does not create a valid session in this backend. Use an enabled rental account. Revoked sessions and disabled accounts cannot submit further events. Restart the agent and sign in after receiving a new password or session.

## Interface

- **Overview** shows device, user, session, and event counts, seven-day activity, and recent sessions.
- **Devices** shows device identity and the most recently received activity.
- **Sessions** shows the latest 100 sign-ins, protected verification photos, and session revocation.
- **Activity** searches event payloads and user names, filters event categories, and loads older records in pages of 100.
- **Users** creates rental accounts, resets passwords, and enables or disables access.
- **Setup** provides connection instructions and a downloadable agent configuration.

Recent-device status means an event arrived in the last five minutes. Idle agents may have no new events to send, so this status is an activity indicator. Overview counts and time labels come from stored records. No sample users or activity are seeded.

## Backend and data

The Node server stores structured data in `portal/data/portal.db` and verification images in `portal/data/photos/`. Set `DATA_DIR` in `.env` to choose another local storage directory. Back up that directory to retain accounts and activity. User photos and database contents are ignored by Git.

Owner authentication uses a salted password hash stored in SQLite with an HttpOnly, SameSite cookie. The `.env` credentials initialize that hash on first startup only; changing `ADMIN_PASSWORD` afterward does not overwrite a reset password. The local gateway removes caller-supplied identity headers and inserts its trusted owner identity only after cookie validation. Administrative mutations require a matching Origin header. Rental-user passwords use individually salted PBKDF2-SHA256 hashes. Login attempts are rate-limited, and photo routes require owner authorization.

The API uses a storage adapter so its persistence logic can also be exercised with isolated SQLite databases during tests. Schema definitions are in `db/schema.js`. Generated SQL migrations and their metadata are in `drizzle/`. Append migrations with `npm run db:generate` when the schema changes. Applied migrations must remain immutable.

### Agent login

`POST /api/agent/login` accepts a JSON object with `email`, `password`, and `secret_photo_base64`. The photo must be a JPEG data URL up to 2 MB. Successful authentication returns an opaque `session_id` with `success: true`.

The agent captures a webcam photo during sign-in and collects foreground-app titles, browser history, and Windows session events. Inform renters of this collection before operating it. Login passwords are not stored in activity rows.

### Agent synchronization

`POST /api/agent/sync` accepts `session_events`, `app_usage_events`, and `browser_visit_events` using the original agent's column names. Its acknowledgement fields are `synced_session_events`, `synced_app_usage_events`, and `synced_browser_visit_events`, containing original local event IDs.

A session binds to its first reported device serial. Unknown, revoked, disabled-user, and different-device sessions are rejected. Duplicate rows are identified by session, event kind, local event ID, and device serial. Valid writes execute in an atomic database batch. Only confirmed stored IDs are acknowledged, allowing retry after network failures without duplicate events.

The request limit is 8 MB, with up to 1000 rows per event category and up to 20 sessions per request. The supplied launcher keeps individual batches below the row limits. The endpoint intentionally requires a portal-created session ID instead of accepting the old hardcoded admin bypass.

## Verification

```powershell
npm test
npm run build
```

Automated tests cover password hashing, admin identity and Origin checks, protected photos, rejected credentials, retry deduplication, device binding, owner isolation, revocation, login throttling, local owner sign-in/sign-out, reset expiry and single use, session revocation, account privacy, recovery throttling, concurrent reset requests, and email failures. The local-server test starts a temporary loopback server with a temporary database and shuts it down afterward.

The frontend production build and automated backend tests are verified. Visual browser QA remains unverified because the managed preview relay was unavailable. Windows camera capture and end-to-end operation with a real laptop remain unverified. The lost backend's internal behavior could not be recovered, so this implementation follows the contracts found in the monitor agent.
