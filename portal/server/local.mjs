import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { mkdir, readFile, writeFile, unlink, readdir } from "node:fs/promises";
import { randomBytes, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleApi } from "./api.mjs";
import { hashPassword, verifyPassword } from "./security.mjs";
import { createPasswordRecovery, configuredMailer } from "./password-reset.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT || 3000);
const origin = `http://127.0.0.1:${port}`;
const adminEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const adminPassword = process.env.ADMIN_PASSWORD || "";
if (
  !adminEmail ||
  adminPassword.length < 12 ||
  adminPassword === "replace-with-a-long-unique-password"
)
  throw new Error(
    "Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) in portal/.env before starting.",
  );
const directory = path.resolve(root, process.env.DATA_DIR || "data");
await mkdir(directory, { recursive: true, mode: 0o700 });
await mkdir(path.join(directory, "photos"), { recursive: true, mode: 0o700 });
const sqlite = new DatabaseSync(path.join(directory, "portal.db"));
sqlite.exec(
  "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS _portal_migrations(name TEXT PRIMARY KEY);",
);
for (const name of (await readdir(path.join(root, "drizzle")))
  .filter((name) => name.endsWith(".sql"))
  .sort()) {
  if (
    sqlite.prepare("SELECT name FROM _portal_migrations WHERE name=?").get(name)
  )
    continue;
  sqlite.exec("BEGIN");
  try {
    sqlite.exec(await readFile(path.join(root, "drizzle", name), "utf8"));
    sqlite.prepare("INSERT INTO _portal_migrations(name) VALUES (?)").run(name);
    sqlite.exec("COMMIT");
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
}
// Environment credentials bootstrap the owner once. Resets persist across restarts.
if (
  !sqlite
    .prepare("SELECT email FROM owner_credentials WHERE email=?")
    .get(adminEmail)
) {
  sqlite
    .prepare("INSERT INTO owner_credentials(email,password_hash) VALUES (?,?)")
    .run(adminEmail, await hashPassword(adminPassword));
}
function prepare(sql) {
  let args = [];
  return {
    bind(...values) {
      args = values;
      return this;
    },
    async first() {
      return sqlite.prepare(sql).get(...args) || null;
    },
    async all() {
      return { results: sqlite.prepare(sql).all(...args) };
    },
    runSync() {
      const result = sqlite.prepare(sql).run(...args);
      return { success: true, meta: { changes: result.changes } };
    },
    async run() {
      return this.runSync();
    },
  };
}
function photoPath(key) {
  if (!/^verification\/[a-f0-9-]+\.jpg$/.test(key))
    throw new Error("Invalid photo key");
  return path.join(directory, "photos", path.basename(key));
}
const env = {
  DB: {
    prepare,
    async batch(queries) {
      sqlite.exec("BEGIN");
      try {
        const result = queries.map((query) => query.runSync());
        sqlite.exec("COMMIT");
        return result;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  },
  BUCKET: {
    async put(key, bytes) {
      await writeFile(photoPath(key), bytes, { mode: 0o600 });
    },
    async get(key) {
      try {
        return { body: await readFile(photoPath(key)) };
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },
    async delete(key) {
      await unlink(photoPath(key)).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    },
  },
};
const sessions = new Map(),
  attempts = new Map();
function equal(a, b) {
  const left = Buffer.from(a),
    right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
const page = (error = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in · Legit Rental Hub</title><style>body{margin:0;background:#f2f6f4;color:#243b33;font:16px system-ui;min-height:100vh;display:grid;place-items:center}form{background:white;border:1px solid #dce7e1;border-radius:16px;padding:36px;width:min(360px,75vw);box-shadow:0 16px 60px #173e2610}h1{font-size:25px;margin-bottom:8px}p{color:#7e9086;line-height:1.6}label{display:block;margin-top:20px;font-size:14px}input{display:block;margin-top:8px;padding:12px;box-sizing:border-box;width:100%;border:1px solid #d8e4de;border-radius:7px;font:inherit}button{margin-top:24px;background:#16745a;color:white;padding:13px;border:0;border-radius:7px;width:100%;font:inherit;cursor:pointer}.error{color:#ad4e42}</style></head><body><form method="post" action="/auth/login"><h1>Legit Rental Hub</h1><p>Sign in to your local owner workspace.</p>${error ? '<p class="error">' + error + "</p>" : ""}<label>Email<input name="email" type="email" required autocomplete="username"></label><label>Password<input name="password" type="password" required autocomplete="current-password"></label><button>Sign in</button><p><a href="/auth/forgot-password">Forgot password?</a></p></form></body></html>`;
function redirect(location, cookie) {
  return new Response(null, {
    status: 303,
    headers: {
      Location: location,
      ...(cookie ? { "Set-Cookie": cookie } : {}),
    },
  });
}
const recoverPassword = createPasswordRecovery({
  sqlite,
  origin,
  clearOwnerSessions: () => sessions.clear(),
  sendMail: configuredMailer(),
});
async function dispatch(request, bytes, headers) {
  const url = new URL(request.url, origin);
  if (headers.get("host") !== new URL(origin).host)
    return new Response("Use " + origin, { status: 400 });
  const recovery = await recoverPassword({
    pathname: url.pathname,
    method: request.method,
    headers,
    form: new URLSearchParams(bytes.toString()),
    address: request.socket.remoteAddress,
    url,
  });
  if (recovery) return recovery;
  const sid = (headers.get("cookie") || "").match(
    /(?:^|;\s*)portal_session=([a-f0-9]{64})(?:;|$)/,
  )?.[1];
  const authorized = sid && sessions.get(sid) > Date.now();
  if (url.pathname === "/auth/logout") {
    if (sid) sessions.delete(sid);
    return redirect(
      "/auth/login",
      "portal_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
    );
  }
  if (url.pathname === "/auth/login") {
    if (request.method === "GET")
      return new Response(page(), {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    if (request.method !== "POST")
      return new Response("Method not allowed", { status: 405 });
    if (headers.get("origin") !== origin)
      return new Response("Invalid origin", { status: 403 });
    const address = request.socket.remoteAddress;
    const attempt = attempts.get(address) || { count: 0, since: Date.now() };
    if (Date.now() - attempt.since > 900000) {
      attempt.count = 0;
      attempt.since = Date.now();
    }
    attempt.count++;
    attempts.set(address, attempt);
    if (attempt.count > 10)
      return new Response(page("Too many attempts. Try again in 15 minutes."), {
        status: 429,
        headers: { "Content-Type": "text/html" },
      });
    const form = new URLSearchParams(bytes.toString());
    const storedHash = sqlite
      .prepare("SELECT password_hash FROM owner_credentials WHERE email=?")
      .get(adminEmail).password_hash;
    const passwordValid = await verifyPassword(
      (form.get("password") || "").slice(0, 257),
      storedHash,
    );
    if (
      !equal((form.get("email") || "").trim().toLowerCase(), adminEmail) ||
      !passwordValid ||
      sqlite
        .prepare("SELECT password_hash FROM owner_credentials WHERE email=?")
        .get(adminEmail).password_hash !== storedHash
    )
      return new Response(page("Invalid email or password."), {
        status: 401,
        headers: { "Content-Type": "text/html" },
      });
    attempts.delete(address);
    for (const [key, expires] of sessions)
      if (expires < Date.now()) sessions.delete(key);
    const token = randomBytes(32).toString("hex");
    sessions.set(token, Date.now() + 8 * 3600000);
    return redirect(
      "/",
      "portal_session=" +
        token +
        "; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800",
    );
  }
  // The local gateway replaces identity headers. Browser-supplied headers never grant access.
  headers.delete("oai-authenticated-user-id");
  headers.delete("oai-authenticated-user-email");
  headers.set("cf-connecting-ip", request.socket.remoteAddress || "local");
  if (authorized) {
    headers.set("oai-authenticated-user-id", "local-owner");
    headers.set("oai-authenticated-user-email", adminEmail);
  }
  if (url.pathname.startsWith("/api/"))
    return handleApi(
      new Request(url, {
        method: request.method,
        headers,
        body: ["GET", "HEAD"].includes(request.method) ? undefined : bytes,
      }),
      env,
    );
  if (!authorized) return redirect("/auth/login");
  if (!["GET", "HEAD"].includes(request.method))
    return new Response("Method not allowed", { status: 405 });
  const files = {
    "/": "index.html",
    "/app.js": "app.js",
    "/app.css": "app.css",
  };
  if (!files[url.pathname]) return new Response("Not found", { status: 404 });
  const type = url.pathname.endsWith(".js")
    ? "application/javascript"
    : url.pathname.endsWith(".css")
      ? "text/css"
      : "text/html; charset=utf-8";
  return new Response(
    await readFile(path.join(root, "dist/client", files[url.pathname])),
    {
      headers: {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
const server = http.createServer(async (request, response) => {
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 8_000_000) {
        response.writeHead(413);
        response.end("Request too large");
        return;
      }
      chunks.push(chunk);
    }
    const result = await dispatch(
      request,
      Buffer.concat(chunks),
      new Headers(request.headers),
    );
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    console.error("Local server error", error.message);
    response.writeHead(500, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ success: false, error: "Server error." }));
  }
});
server.listen(port, "127.0.0.1", () =>
  console.log(`Legit Rental Hub is running locally at ${origin}`),
);
