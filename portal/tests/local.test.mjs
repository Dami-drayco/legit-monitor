import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, createHash } from "node:crypto";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";

test("local owner sign-in protects the dashboard and config download", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "legit-portal-test-"));
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["server/local.mjs"], {
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: data,
      ADMIN_EMAIL: "owner@example.test",
      ADMIN_PASSWORD: "test-owner-password-123",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  server.stderr.on("data", (chunk) => {
    output += chunk;
  });
  try {
    await Promise.race([
      new Promise((resolve, reject) => {
        server.stdout.on("data", (chunk) => {
          if (String(chunk).includes("running locally")) resolve();
        });
        server.once("exit", (code) =>
          reject(new Error(`Server exited ${code}: ${output}`)),
        );
      }),
      new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error("Server readiness timeout")),
          10000,
        ).unref(),
      ),
    ]);
    const loginPage = await fetch(origin + "/auth/login");
    assert.match(await loginPage.text(), /Forgot password\?/);
    const forgotPage = await fetch(origin + "/auth/forgot-password");
    assert.equal(forgotPage.status, 200);
    assert.match(await forgotPage.text(), /Rental user/);
    const invalidReset = await fetch(
      origin + "/auth/reset-password?token=invalid",
    );
    assert.equal(invalidReset.status, 400);
    const anonymous = await fetch(origin + "/api/admin/state", {
      headers: { "oai-authenticated-user-id": "spoofed" },
    });
    assert.equal(anonymous.status, 401);
    const signIn = await fetch(origin + "/auth/login", {
      method: "POST",
      redirect: "manual",
      headers: {
        Origin: origin,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        email: "owner@example.test",
        password: "test-owner-password-123",
      }),
    });
    assert.equal(signIn.status, 303);
    let cookie = signIn.headers.get("set-cookie").split(";")[0];
    assert.match(signIn.headers.get("set-cookie"), /HttpOnly/);
    const state = await fetch(origin + "/api/admin/state", {
      headers: { Cookie: cookie },
    });
    assert.equal(state.status, 200);
    assert.deepEqual((await state.json()).users, []);
    const config = await fetch(origin + "/api/admin/agent-config", {
      headers: { Cookie: cookie },
    });
    assert.equal(config.status, 200);
    assert.equal((await config.json()).portal_url, origin);
    const forbidden = await fetch(origin + "/api/admin/users", {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: "https://evil.example",
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    assert.equal(forbidden.status, 403);
    // Seed a reset token as though delivered by email, then exercise the real gateway.
    const db = new DatabaseSync(path.join(data, "portal.db"));
    const resetToken = randomBytes(32).toString("hex");
    const priorHash = db
      .prepare("SELECT password_hash FROM owner_credentials")
      .get().password_hash;
    db.prepare("INSERT INTO password_resets VALUES (?,?,?,?,?)").run(
      createHash("sha256").update(resetToken).digest("hex"),
      "owner",
      "owner@example.test",
      priorHash,
      Date.now() + 1800000,
    );
    const reset = await fetch(origin + "/auth/reset-password", {
      method: "POST",
      headers: { Origin: origin },
      body: new URLSearchParams({
        token: resetToken,
        password: "new-owner-password-456",
        confirm: "new-owner-password-456",
      }),
    });
    assert.equal(reset.status, 200);
    assert.notEqual(
      db.prepare("SELECT password_hash FROM owner_credentials").get()
        .password_hash,
      priorHash,
    );
    db.close();
    assert.equal(
      (
        await fetch(origin + "/api/admin/state", {
          headers: { Cookie: cookie },
        })
      ).status,
      401,
    );
    const loginWith = (password) =>
      fetch(origin + "/auth/login", {
        method: "POST",
        redirect: "manual",
        headers: { Origin: origin },
        body: new URLSearchParams({ email: "owner@example.test", password }),
      });
    assert.equal((await loginWith("test-owner-password-123")).status, 401);
    const newLogin = await loginWith("new-owner-password-456");
    assert.equal(newLogin.status, 303);
    cookie = newLogin.headers.get("set-cookie").split(";")[0];
    const logout = await fetch(origin + "/auth/logout", {
      headers: { Cookie: cookie },
      redirect: "manual",
    });
    assert.equal(logout.status, 303);
    assert.equal(
      (
        await fetch(origin + "/api/admin/state", {
          headers: { Cookie: cookie },
        })
      ).status,
      401,
    );
  } finally {
    server.kill();
    await once(server, "exit").catch(() => {});
    await rm(data, { recursive: true, force: true });
  }
});
