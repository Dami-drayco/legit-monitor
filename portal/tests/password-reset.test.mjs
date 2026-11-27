import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile, readdir } from "node:fs/promises";
import {
  createPasswordRecovery,
  configuredMailer,
} from "../server/password-reset.mjs";
import { hashPassword, verifyPassword } from "../server/security.mjs";

async function setup() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of (await readdir("drizzle"))
    .filter((x) => x.endsWith(".sql"))
    .sort())
    sqlite.exec(await readFile("drizzle/" + name, "utf8"));
  const hash = await hashPassword("original-password-123");
  sqlite
    .prepare("INSERT INTO owner_credentials VALUES (?,?)")
    .run("owner@example.test", hash);
  sqlite
    .prepare("INSERT INTO users VALUES (?,?,?,?,?,?,?)")
    .run(
      "renter",
      "local-owner",
      "Renter",
      "renter@example.test",
      hash,
      1,
      new Date().toISOString(),
    );
  sqlite
    .prepare(
      "INSERT INTO sessions(id,user_id,photo_key,created_at) VALUES (?,?,?,?)",
    )
    .run("session", "renter", "photo", "today");
  let clock = Date.now(),
    cleared = 0;
  const mail = [];
  const options = {
    sqlite,
    origin: "http://127.0.0.1:3000",
    now: () => clock,
    clearOwnerSessions: () => cleared++,
    sendMail: async (x) => mail.push(x),
  };
  const handler = createPasswordRecovery(options);
  const call = (
    pathname,
    data,
    handlerOverride = handler,
    origin = options.origin,
  ) =>
    handlerOverride({
      pathname: pathname.split("?")[0],
      method: data ? "POST" : "GET",
      headers: new Headers({ Origin: origin }),
      form: new URLSearchParams(data),
      address: "local",
      url: new URL(pathname, options.origin),
    });
  const request = (kind = "owner", email = "owner@example.test") =>
    call("/auth/forgot-password", { kind, email });
  const token = () => new URL(mail.at(-1).link).searchParams.get("token");
  const reset = (value = token(), password = "replacement-password-123") =>
    call("/auth/reset-password", { token: value, password, confirm: password });
  return {
    sqlite,
    mail,
    options,
    call,
    request,
    token,
    reset,
    advance: () => (clock += 1800001),
    cleared: () => cleared,
  };
}

test("owner recovery uses hashed expiring single-use tokens and revokes owner sessions", async (t) => {
  const f = await setup();
  t.after(() => f.sqlite.close());
  assert.equal((await f.request()).status, 200);
  const token = f.token();
  const row = f.sqlite.prepare("SELECT * FROM password_resets").get();
  assert.notEqual(row.token_hash, token);
  const form = await f.call("/auth/reset-password?token=" + token);
  assert.equal(form.headers.get("referrer-policy"), "no-referrer");
  assert.equal(form.headers.get("cache-control"), "no-store");
  assert.equal((await f.reset()).status, 200);
  assert.equal(f.cleared(), 1);
  const hash = f.sqlite
    .prepare("SELECT password_hash FROM owner_credentials")
    .get().password_hash;
  assert.ok(await verifyPassword("replacement-password-123", hash));
  assert.ok(!(await verifyPassword("original-password-123", hash)));
  assert.equal((await f.reset(token)).status, 400);
});

test("rental recovery revokes agent sessions and rejects expired, disabled and stale links", async (t) => {
  const f = await setup();
  t.after(() => f.sqlite.close());
  await f.request("rental", "renter@example.test");
  const expired = f.token();
  f.advance();
  assert.equal((await f.reset(expired)).status, 400);
  await f.request("rental", "renter@example.test");
  const disabled = f.token();
  f.sqlite.exec("UPDATE users SET enabled=0");
  assert.equal((await f.reset(disabled)).status, 400);
  f.sqlite.exec("UPDATE users SET enabled=1");
  await f.request("rental", "renter@example.test");
  const stale = f.token();
  f.sqlite
    .prepare("UPDATE users SET password_hash=?")
    .run(await hashPassword("admin-changed-password"));
  assert.equal((await f.reset(stale)).status, 400);
  f.advance();
  await f.request("rental", "renter@example.test");
  assert.equal((await f.reset()).status, 200);
  assert.equal(
    f.sqlite.prepare("SELECT revoked FROM sessions").get().revoked,
    1,
  );
  assert.ok(
    await verifyPassword(
      "replacement-password-123",
      f.sqlite.prepare("SELECT password_hash FROM users").get().password_hash,
    ),
  );
});

test("unknown and disabled accounts receive identical messages, requests are throttled", async (t) => {
  const f = await setup();
  t.after(() => f.sqlite.close());
  const known = await (await f.request()).text();
  assert.equal(
    await (await f.request("owner", "unknown@example.test")).text(),
    known,
  );
  f.sqlite.exec("UPDATE users SET enabled=0");
  assert.equal(
    await (await f.request("rental", "renter@example.test")).text(),
    known,
  );
  assert.equal(f.mail.length, 1);
  await f.request();
  await f.request();
  await f.request();
  assert.equal(f.mail.length, 3);
  for (let i = 0; i < 5; i++) await f.request();
  assert.equal((await f.request()).status, 429);
});

test("reset validates passwords, origin and concurrent token use", async (t) => {
  const f = await setup();
  t.after(() => f.sqlite.close());
  await f.request();
  assert.equal((await f.reset(f.token(), "short")).status, 400);
  assert.equal(
    (
      await f.call("/auth/reset-password", {
        token: f.token(),
        password: "long-new-password",
        confirm: "different-password",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.call(
        "/auth/forgot-password",
        { kind: "owner", email: "owner@example.test" },
        undefined,
        "https://evil.test",
      )
    ).status,
    403,
  );
  const results = await Promise.all([f.reset(), f.reset()]);
  assert.deepEqual(results.map((x) => x.status).sort(), [200, 400]);
});

test("missing email configuration is explicit and failed delivery removes the token", async (t) => {
  const f = await setup();
  t.after(() => f.sqlite.close());
  assert.equal(configuredMailer({}), null);
  const missing = createPasswordRecovery({ ...f.options, sendMail: null });
  assert.equal(
    (
      await f.call(
        "/auth/forgot-password",
        { kind: "owner", email: "owner@example.test" },
        missing,
      )
    ).status,
    503,
  );
  const failed = createPasswordRecovery({
    ...f.options,
    sendMail: async () => {
      throw new Error("provider unavailable");
    },
  });
  assert.equal(
    (
      await f.call(
        "/auth/forgot-password",
        { kind: "owner", email: "owner@example.test" },
        failed,
      )
    ).status,
    200,
  );
  assert.equal(
    f.sqlite.prepare("SELECT count(*) AS n FROM password_resets").get().n,
    0,
  );
});
