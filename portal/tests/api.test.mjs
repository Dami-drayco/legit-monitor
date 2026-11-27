import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { handleApi } from "../server/api.mjs";
import {
  hashPassword,
  verifyPassword,
  photoBytes,
} from "../server/security.mjs";
function storage() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(
      new URL(
        "../drizzle/" +
          readdirSync("drizzle").find((name) => name.endsWith(".sql")),
        import.meta.url,
      ),
      "utf8",
    ),
  );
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
      async run() {
        const result = sqlite.prepare(sql).run(...args);
        return { success: true, meta: { changes: result.changes } };
      },
    };
  }
  const photos = new Map();
  return {
    DB: {
      prepare,
      async batch(queries) {
        sqlite.exec("BEGIN");
        try {
          const results = [];
          for (const q of queries) results.push(await q.run());
          sqlite.exec("COMMIT");
          return results;
        } catch (e) {
          sqlite.exec("ROLLBACK");
          throw e;
        }
      },
    },
    BUCKET: {
      async put(k, b) {
        photos.set(k, b);
      },
      async get(k) {
        return photos.has(k) ? { body: photos.get(k) } : null;
      },
      async delete(k) {
        photos.delete(k);
      },
    },
    sqlite,
  };
}
function call(env, path, method = "GET", body, owner = "owner") {
  const headers = {
    "Content-Type": "application/json",
    Origin: "https://portal.test",
    "cf-connecting-ip": "127.0.0.1",
  };
  if (owner) headers["oai-authenticated-user-id"] = owner;
  return handleApi(
    new Request("https://portal.test" + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
  );
}
const account = {
  name: "Test User",
  email: "user@example.com",
  password: "correct-password-123",
};
const photo = "data:image/jpeg;base64,/9j/2Q==";
async function setup() {
  const env = storage();
  assert.equal(
    (await call(env, "/api/admin/users", "POST", account)).status,
    201,
  );
  const login = await call(
    env,
    "/api/agent/login",
    "POST",
    { ...account, secret_photo_base64: photo },
    null,
  );
  const { session_id } = await login.json();
  assert.ok(session_id);
  return { env, id: session_id };
}
function event(id, Id = 1) {
  return {
    Id,
    SessionId: id,
    DeviceSerial: "DEVICE-1",
    DeviceBrand: "Lenovo",
    DeviceModel: "ThinkPad",
    Hostname: "HUB-01",
    Username: "renter",
    EventType: "AgentStart",
    EventTimeUtc: new Date().toISOString(),
  };
}
test("password hashes are salted and validated", async () => {
  const a = await hashPassword(account.password),
    b = await hashPassword(account.password);
  assert.notEqual(a, b);
  assert.equal(await verifyPassword(account.password, a), true);
  assert.equal(await verifyPassword("wrong", a), false);
  assert.throws(() => photoBytes("not an image"));
});
test("admin endpoints require identity and matching origin", async () => {
  const env = storage();
  assert.equal(
    (await call(env, "/api/admin/state", "GET", undefined, null)).status,
    401,
  );
  const r = await handleApi(
    new Request("https://portal.test/api/admin/users", {
      method: "POST",
      headers: {
        "oai-authenticated-user-id": "owner",
        Origin: "https://other.test",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(account),
    }),
    env,
  );
  assert.equal(r.status, 403);
});
test("login authenticates, stores protected photo, and rejects wrong passwords", async () => {
  const { env, id } = await setup();
  assert.equal(
    (await call(env, `/api/admin/sessions/${id}/photo`)).status,
    200,
  );
  assert.equal(
    (
      await call(
        env,
        `/api/admin/sessions/${id}/photo`,
        "GET",
        undefined,
        "other",
      )
    ).status,
    404,
  );
  const r = await call(
    env,
    "/api/agent/login",
    "POST",
    { ...account, password: "wrong", secret_photo_base64: photo },
    null,
  );
  assert.equal(r.status, 401);
});
test("sync is idempotent and acknowledges persisted IDs", async () => {
  const { env, id } = await setup();
  const body = { session_events: [event(id)] };
  for (let i = 0; i < 2; i++) {
    const r = await call(env, "/api/agent/sync", "POST", body, null);
    assert.equal(r.status, 200);
    assert.deepEqual((await r.json()).synced_session_events, [1]);
  }
  assert.equal(env.sqlite.prepare("SELECT COUNT(*) n FROM events").get().n, 1);
  const r = await call(env, "/api/admin/state");
  const data = await r.json();
  assert.equal(data.devices.length, 1);
  assert.equal(data.totals.events, 1);
});
test("invalid and cross-device events are rejected before persistence", async () => {
  const { env, id } = await setup();
  await call(
    env,
    "/api/agent/sync",
    "POST",
    { session_events: [event(id)] },
    null,
  );
  const wrong = { ...event(id, 2), DeviceSerial: "DEVICE-2" };
  assert.equal(
    (
      await call(
        env,
        "/api/agent/sync",
        "POST",
        { session_events: [wrong] },
        null,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await call(
        env,
        "/api/agent/sync",
        "POST",
        { session_events: [event("ADMIN_OVERRIDE_SESSION")] },
        null,
      )
    ).status,
    401,
  );
  assert.equal(env.sqlite.prepare("SELECT COUNT(*) n FROM events").get().n, 1);
});
test("owner isolation, disable and session revocation are enforced", async () => {
  const { env, id } = await setup();
  const other = await (
    await call(env, "/api/admin/state", "GET", undefined, "other")
  ).json();
  assert.equal(other.users.length, 0);
  await call(env, `/api/admin/sessions/${id}/revoke`, "POST", {});
  assert.equal(
    (
      await call(
        env,
        "/api/agent/sync",
        "POST",
        { session_events: [event(id)] },
        null,
      )
    ).status,
    401,
  );
});
test("login throttling rejects repeated bad credentials", async () => {
  const env = storage();
  for (let i = 0; i < 15; i++)
    assert.equal(
      (await call(env, "/api/agent/login", "POST", account, null)).status,
      401,
    );
  assert.equal(
    (await call(env, "/api/agent/login", "POST", account, null)).status,
    429,
  );
});
