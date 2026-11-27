import {
  hashPassword,
  verifyPassword,
  photoBytes,
  parseEvents,
  requireText,
  HttpError,
} from "./security.mjs";
const json = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
const now = () => new Date().toISOString();
const statement = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);
async function bodyOf(request) {
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new HttpError(415, "Send JSON.");
  if (Number(request.headers.get("content-length")) > 8_000_000)
    throw new HttpError(413, "Request is too large.");
  const text = await request.text();
  if (text.length > 8_000_000)
    throw new HttpError(413, "Request is too large.");
  try {
    const value = JSON.parse(text);
    if (!value || Array.isArray(value) || typeof value !== "object")
      throw Error();
    return value;
  } catch {
    throw new HttpError(400, "Invalid JSON.");
  }
}
async function login(request, env) {
  const body = await bodyOf(request);
  const email = requireText(body.email, "email", 254).trim().toLowerCase();
  const password = requireText(body.password, "password", 256);
  const bucket = Math.floor(Date.now() / 900000);
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const key = `${ip}:${email}`;
  const attempt = await statement(
    env,
    `INSERT INTO login_attempts(key,attempts,window_start) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN window_start=excluded.window_start THEN attempts+1 ELSE 1 END, window_start=excluded.window_start RETURNING attempts`,
    key,
    bucket,
  ).first();
  if (attempt.attempts > 15)
    throw new HttpError(429, "Too many attempts. Try again in 15 minutes.");
  const user = await statement(
    env,
    "SELECT * FROM users WHERE email=?",
    email,
  ).first();
  const fallback = "pbkdf2$00000000000000000000000000000000$" + "0".repeat(64);
  const valid = await verifyPassword(password, user?.password_hash || fallback);
  if (!valid || !user?.enabled)
    throw new HttpError(401, "Invalid credentials.");
  const bytes = photoBytes(body.secret_photo_base64);
  const id = crypto.randomUUID();
  const photoKey = `verification/${id}.jpg`;
  await env.BUCKET.put(photoKey, bytes, {
    httpMetadata: { contentType: "image/jpeg" },
  });
  try {
    await statement(
      env,
      "INSERT INTO sessions(id,user_id,photo_key,created_at) VALUES (?,?,?,?)",
      id,
      user.id,
      photoKey,
      now(),
    ).run();
  } catch (error) {
    await env.BUCKET.delete(photoKey);
    throw error;
  }
  await statement(
    env,
    "DELETE FROM login_attempts WHERE key=? OR window_start<?",
    key,
    bucket - 4,
  ).run();
  return json({ success: true, session_id: id });
}
async function sync(request, env) {
  const events = parseEvents(await bodyOf(request));
  const serials = new Map();
  for (const { row } of events) {
    if (
      serials.has(row.SessionId) &&
      serials.get(row.SessionId) !== row.DeviceSerial
    )
      throw new HttpError(400, "A session must belong to one device.");
    serials.set(row.SessionId, row.DeviceSerial);
  }
  if (serials.size > 20)
    throw new HttpError(400, "Send no more than 20 sessions per sync.");
  for (const [id, serial] of serials) {
    const session = await statement(
      env,
      "SELECT s.*,u.enabled FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=?",
      id,
    ).first();
    if (!session || !session.enabled || session.revoked)
      throw new HttpError(401, "Session unavailable. Sign in again.");
    if (session.device_serial && session.device_serial !== serial)
      throw new HttpError(403, "Session belongs to another device.");
  }
  const receivedAt = now();
  // Each insert repeats the authorization and device checks inside the atomic batch.
  const queries = [];
  for (const [id, serial] of serials)
    queries.push(
      statement(
        env,
        `UPDATE sessions SET device_serial=COALESCE(device_serial,?),last_seen=? WHERE id=? AND revoked=0 AND (device_serial IS NULL OR device_serial=?) AND EXISTS(SELECT 1 FROM users WHERE id=sessions.user_id AND enabled=1)`,
        serial,
        receivedAt,
        id,
        serial,
      ),
    );
  for (const { row, kind, time } of events)
    queries.push(
      statement(
        env,
        `INSERT INTO events(session_id,kind,client_id,device_serial,event_time,payload,received_at) SELECT s.id,?,?,?,?,?,? FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.device_serial=? AND s.revoked=0 AND u.enabled=1 ON CONFLICT(session_id,kind,client_id,device_serial) DO NOTHING`,
        kind,
        row.Id,
        row.DeviceSerial,
        time,
        JSON.stringify(row),
        receivedAt,
        row.SessionId,
        row.DeviceSerial,
      ),
    );
  if (queries.length) await env.DB.batch(queries);
  const result = {
    success: true,
    synced_session_events: [],
    synced_app_usage_events: [],
    synced_browser_visit_events: [],
  };
  // Confirm persisted IDs before acknowledging, including retried batches.
  for (const [id, serial] of serials) {
    const stored = await statement(
      env,
      "SELECT kind,client_id FROM events WHERE session_id=? AND device_serial=?",
      id,
      serial,
    ).all();
    const found = new Set(
      stored.results.map((row) => `${row.kind}:${row.client_id}`),
    );
    for (const event of events.filter((event) => event.row.SessionId === id)) {
      if (found.has(`${event.kind}:${event.row.Id}`))
        result[`synced_${event.key}`].push(event.row.Id);
    }
  }
  return json(result);
}
function adminIdentity(request) {
  const id = request.headers.get("oai-authenticated-user-id");
  if (!id) throw new HttpError(401, "Sign in to manage this portal.");
  if (
    !["GET", "HEAD"].includes(request.method) &&
    request.headers.get("origin") !== new URL(request.url).origin
  )
    throw new HttpError(403, "Request origin does not match.");
  return id;
}
async function state(request, env, owner) {
  const users = await statement(
    env,
    "SELECT id,name,email,enabled,created_at FROM users WHERE owner_id=? ORDER BY created_at DESC",
    owner,
  ).all();
  const sessions = await statement(
    env,
    `SELECT s.id,s.created_at,s.last_seen,s.device_serial,s.revoked,u.name,u.email,(SELECT json_extract(payload,'$.EventType') FROM events WHERE session_id=s.id AND kind='session' ORDER BY event_time DESC,id DESC LIMIT 1) AS last_event FROM sessions s JOIN users u ON u.id=s.user_id WHERE u.owner_id=? ORDER BY s.created_at DESC LIMIT 100`,
    owner,
  ).all();
  const devices = await statement(
    env,
    `SELECT e.device_serial,e.payload,e.received_at,u.name FROM events e JOIN sessions s ON s.id=e.session_id JOIN users u ON u.id=s.user_id WHERE u.owner_id=? AND e.id=(SELECT MAX(e2.id) FROM events e2 JOIN sessions s2 ON s2.id=e2.session_id JOIN users u2 ON u2.id=s2.user_id WHERE e2.device_serial=e.device_serial AND u2.owner_id=?) ORDER BY e.received_at DESC LIMIT 200`,
    owner,
    owner,
  ).all();
  const totals = await statement(
    env,
    `SELECT COUNT(*) AS events,COUNT(DISTINCT e.device_serial) AS devices FROM events e JOIN sessions s ON s.id=e.session_id JOIN users u ON u.id=s.user_id WHERE u.owner_id=?`,
    owner,
  ).first();
  const daily = await statement(
    env,
    `SELECT substr(e.received_at,1,10) AS day,e.kind,COUNT(*) AS count FROM events e JOIN sessions s ON s.id=e.session_id JOIN users u ON u.id=s.user_id WHERE u.owner_id=? AND e.received_at>=? GROUP BY day,e.kind ORDER BY day`,
    owner,
    new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10),
  ).all();
  return json({
    users: users.results,
    sessions: sessions.results,
    devices: devices.results.map((d) => ({
      ...d,
      payload: JSON.parse(d.payload),
    })),
    totals,
    daily: daily.results,
    viewer:
      request.headers.get("oai-authenticated-user-email") || "Portal owner",
  });
}
async function admin(request, env, url) {
  const owner = adminIdentity(request);
  const path = url.pathname;
  if (path === "/api/admin/agent-config" && request.method === "GET") {
    return new Response(JSON.stringify({ portal_url: url.origin }, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "Content-Disposition": "attachment; filename=portal-config.json",
      },
    });
  }
  if (path === "/api/admin/state" && request.method === "GET")
    return state(request, env, owner);
  if (path === "/api/admin/users" && request.method === "POST") {
    const b = await bodyOf(request);
    const name = requireText(b.name, "name", 100).trim();
    const email = requireText(b.email, "email", 254).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new HttpError(400, "Enter a valid email.");
    const password = requireText(b.password, "password", 256);
    if (password.length < 12)
      throw new HttpError(400, "Use a password with at least 12 characters.");
    const exists = await statement(
      env,
      "SELECT id FROM users WHERE email=?",
      email,
    ).first();
    if (exists) throw new HttpError(409, "That email is already registered.");
    try {
      await statement(
        env,
        "INSERT INTO users(id,owner_id,name,email,password_hash,created_at) VALUES (?,?,?,?,?,?)",
        crypto.randomUUID(),
        owner,
        name,
        email,
        await hashPassword(password),
        now(),
      ).run();
    } catch (error) {
      if (String(error).includes("UNIQUE"))
        throw new HttpError(409, "That email is already registered.");
      throw error;
    }
    return json({ success: true }, 201);
  }
  if (path.startsWith("/api/admin/users/") && request.method === "PATCH") {
    const id = path.split("/").at(-1);
    const b = await bodyOf(request);
    const user = await statement(
      env,
      "SELECT id FROM users WHERE id=? AND owner_id=?",
      id,
      owner,
    ).first();
    if (!user) throw new HttpError(404, "User not found.");
    if (typeof b.enabled === "boolean") {
      const updates = [
        statement(
          env,
          "UPDATE users SET enabled=? WHERE id=? AND owner_id=?",
          Number(b.enabled),
          id,
          owner,
        ),
      ];
      if (!b.enabled)
        updates.push(
          statement(env, "UPDATE sessions SET revoked=1 WHERE user_id=?", id),
        );
      await env.DB.batch(updates);
    } else {
      const password = requireText(b.password, "password", 256);
      if (password.length < 12)
        throw new HttpError(400, "Use at least 12 characters.");
      await env.DB.batch([
        statement(
          env,
          "UPDATE users SET password_hash=? WHERE id=? AND owner_id=?",
          await hashPassword(password),
          id,
          owner,
        ),
        statement(env, "UPDATE sessions SET revoked=1 WHERE user_id=?", id),
      ]);
    }
    return json({ success: true });
  }
  if (path === "/api/admin/events" && request.method === "GET") {
    const kind = ["session", "app", "browser"].includes(
      url.searchParams.get("kind"),
    )
      ? url.searchParams.get("kind")
      : "";
    const q = (url.searchParams.get("q") || "").slice(0, 200);
    const session = url.searchParams.get("session") || "";
    const before =
      Number(url.searchParams.get("before")) || Number.MAX_SAFE_INTEGER;
    const rows = await statement(
      env,
      `SELECT e.*,u.name FROM events e JOIN sessions s ON s.id=e.session_id JOIN users u ON u.id=s.user_id WHERE u.owner_id=? AND (?='' OR e.kind=?) AND (?='' OR e.session_id=?) AND e.id<? AND (e.payload LIKE ? OR u.name LIKE ?) ORDER BY e.id DESC LIMIT 101`,
      owner,
      kind,
      kind,
      session,
      session,
      before,
      `%${q}%`,
      `%${q}%`,
    ).all();
    const items = rows.results.slice(0, 100);
    return json({
      items: items.map((row) => ({ ...row, payload: JSON.parse(row.payload) })),
      next: rows.results.length > 100 ? items.at(-1).id : null,
    });
  }
  const photo = path.match(/^\/api\/admin\/sessions\/([^/]+)\/photo$/);
  if (photo && request.method === "GET") {
    const session = await statement(
      env,
      "SELECT s.photo_key FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=? AND u.owner_id=?",
      photo[1],
      owner,
    ).first();
    if (!session) throw new HttpError(404, "Session not found.");
    const image = await env.BUCKET.get(session.photo_key);
    if (!image) throw new HttpError(404, "Photo not found.");
    return new Response(image.body, {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const revoke = path.match(/^\/api\/admin\/sessions\/([^/]+)\/revoke$/);
  if (revoke && request.method === "POST") {
    await statement(
      env,
      "UPDATE sessions SET revoked=1 WHERE id=? AND user_id IN (SELECT id FROM users WHERE owner_id=?)",
      revoke[1],
      owner,
    ).run();
    return json({ success: true });
  }
  throw new HttpError(404, "Endpoint not found.");
}
export async function handleApi(request, env) {
  try {
    const url = new URL(request.url);
    if (url.pathname === "/api/health")
      return json({ service: "Legit Rental Hub", status: "running" });
    if (!env.DB || !env.BUCKET)
      throw new HttpError(503, "Storage is not configured.");
    if (url.pathname === "/api/agent/login" && request.method === "POST")
      return await login(request, env);
    if (url.pathname === "/api/agent/sync" && request.method === "POST")
      return await sync(request, env);
    if (url.pathname.startsWith("/api/admin/"))
      return await admin(request, env, url);
    throw new HttpError(404, "Endpoint not found.");
  } catch (error) {
    if (!(error instanceof HttpError))
      console.error("API failure", error.message);
    return json(
      {
        success: false,
        error:
          error instanceof HttpError
            ? error.message
            : "The server could not complete this request.",
      },
      error.status || 500,
    );
  }
}
