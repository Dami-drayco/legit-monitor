import test from "node:test";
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
    const cookie = signIn.headers.get("set-cookie").split(";")[0];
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
