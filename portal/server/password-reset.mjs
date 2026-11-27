import { createHash, randomBytes } from "node:crypto";
import { hashPassword } from "./security.mjs";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const message =
  "If an enabled account matches that email and account type, a reset link will be emailed to you. Check your inbox and spam folder.";
function page(title, content, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Legit Rental Hub</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f2f6f4;color:#243b33;font:16px system-ui}main{width:min(360px,80vw);padding:32px;background:white;border:1px solid #dce7e1;border-radius:16px}h1{font-size:25px}p{line-height:1.6}label{display:block;margin-top:20px}input,select,button{box-sizing:border-box;width:100%;padding:12px;margin-top:8px;font:inherit;border:1px solid #d8e4de;border-radius:7px}button{margin-top:24px;background:#16745a;color:white;cursor:pointer}a{color:#12634b} .message{padding:12px;background:#edf5f1;border-radius:8px}</style></head><body><main><h1>${title}</h1>${content}<p><a href="/auth/login">Back to owner sign in</a></p></main></body></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      },
    },
  );
}
function forgotForm(note = "", status = 200) {
  return page(
    "Forgot password?",
    `${note ? `<p class="message" role="status">${escape(note)}</p>` : "<p>Enter your account email to receive a password reset link.</p>"}<form method="post"><label>Account type<select name="kind"><option value="owner">Portal owner</option><option value="rental">Rental user</option></select></label><label>Email<input type="email" name="email" required maxlength="254" autocomplete="email"></label><button>Send reset link</button></form>`,
    status,
  );
}
function resetForm(token, note = "", status = 200) {
  return page(
    "Reset your password",
    `${note ? `<p class="message" role="alert">${escape(note)}</p>` : "<p>Choose a new password with at least 12 characters.</p>"}<form method="post" action="/auth/reset-password"><input type="hidden" name="token" value="${escape(token)}"><label>New password<input name="password" type="password" required minlength="12" maxlength="256" autocomplete="new-password"></label><label>Confirm password<input name="confirm" type="password" required minlength="12" maxlength="256" autocomplete="new-password"></label><button>Reset password</button></form>`,
    status,
  );
}
export function createPasswordRecovery({
  sqlite,
  origin,
  clearOwnerSessions,
  sendMail,
  now = Date.now,
}) {
  function account(kind, id) {
    return kind === "owner"
      ? sqlite.prepare("SELECT * FROM owner_credentials WHERE email=?").get(id)
      : sqlite
          .prepare(
            "SELECT * FROM users WHERE id=? AND enabled=1 AND owner_id='local-owner'",
          )
          .get(id);
  }
  function valid(token) {
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const row = sqlite
      .prepare(
        "SELECT * FROM password_resets WHERE token_hash=? AND expires_at>?",
      )
      .get(digest(token), now());
    if (!row) return null;
    const user = account(row.kind, row.account_id);
    return user && user.password_hash === row.password_hash ? row : null;
  }
  function limited(key, limit) {
    const t = now();
    sqlite
      .prepare("DELETE FROM password_reset_attempts WHERE window_start<?")
      .run(t - 900000);
    sqlite
      .prepare(
        "INSERT INTO password_reset_attempts(key,attempts,window_start) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=attempts+1",
      )
      .run(digest(key), t);
    return (
      sqlite
        .prepare("SELECT attempts FROM password_reset_attempts WHERE key=?")
        .get(digest(key)).attempts > limit
    );
  }
  return async function recovery({
    pathname,
    method,
    headers,
    form,
    address,
    url,
  }) {
    if (!["/auth/forgot-password", "/auth/reset-password"].includes(pathname))
      return null;
    if (!["GET", "POST"].includes(method))
      return new Response("Method not allowed", { status: 405 });
    if (method === "POST" && headers.get("origin") !== origin)
      return new Response("Invalid origin", { status: 403 });
    if (pathname === "/auth/forgot-password") {
      if (method === "GET") return forgotForm();
      if (!sendMail)
        return forgotForm(
          "Email recovery is not configured. Contact the portal owner to restore access.",
          503,
        );
      const email = (form.get("email") || "").trim().toLowerCase();
      const kind = form.get("kind");
      if (
        !["owner", "rental"].includes(kind) ||
        email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      )
        return forgotForm("Enter a valid email and account type.", 400);
      if (limited("ip:" + address, 10))
        return forgotForm("Too many requests. Try again in 15 minutes.", 429);
      if (limited(`account:${kind}:${email}`, 3)) return forgotForm(message);
      const user =
        kind === "owner"
          ? sqlite
              .prepare("SELECT * FROM owner_credentials WHERE email=?")
              .get(email)
          : sqlite
              .prepare(
                "SELECT * FROM users WHERE email=? AND enabled=1 AND owner_id='local-owner'",
              )
              .get(email);
      if (user) {
        const token = randomBytes(32).toString("hex");
        const id = kind === "owner" ? user.email : user.id;
        sqlite
          .prepare("DELETE FROM password_resets WHERE expires_at<=?")
          .run(now());
        sqlite
          .prepare(
            "INSERT INTO password_resets(token_hash,kind,account_id,password_hash,expires_at) VALUES (?,?,?,?,?)",
          )
          .run(digest(token), kind, id, user.password_hash, now() + 1800000);
        try {
          await sendMail({
            email,
            link: `${origin}/auth/reset-password?token=${token}`,
          });
        } catch {
          sqlite
            .prepare("DELETE FROM password_resets WHERE token_hash=?")
            .run(digest(token));
          // Do not expose account existence, credentials, or reset links in logs or responses.
          console.error(
            "Password recovery email could not be delivered. Check email provider configuration.",
          );
        }
      }
      return forgotForm(message);
    }
    const token =
      method === "GET"
        ? url.searchParams.get("token") || ""
        : form.get("token") || "";
    const invalid = () =>
      page(
        "Reset link unavailable",
        '<p>This link is invalid, expired, or already used.</p><p><a href="/auth/forgot-password">Request a new reset link</a></p>',
        400,
      );
    if (!valid(token)) return invalid();
    if (method === "GET") return resetForm(token);
    const password = form.get("password") || "";
    if (
      password.length < 12 ||
      password.length > 256 ||
      password !== form.get("confirm")
    )
      return resetForm(
        token,
        "Use 12–256 characters and make sure both passwords match.",
        400,
      );
    const hash = await hashPassword(password);
    sqlite.exec("BEGIN IMMEDIATE");
    let row;
    try {
      row = valid(token); // Recheck after hashing so concurrent requests cannot reuse a link.
      if (!row) {
        sqlite.exec("ROLLBACK");
        return invalid();
      }
      if (row.kind === "owner")
        sqlite
          .prepare("UPDATE owner_credentials SET password_hash=? WHERE email=?")
          .run(hash, row.account_id);
      else {
        sqlite
          .prepare("UPDATE users SET password_hash=? WHERE id=?")
          .run(hash, row.account_id);
        sqlite
          .prepare("UPDATE sessions SET revoked=1 WHERE user_id=?")
          .run(row.account_id);
      }
      sqlite
        .prepare("DELETE FROM password_resets WHERE kind=? AND account_id=?")
        .run(row.kind, row.account_id);
      sqlite.exec("COMMIT");
    } catch (error) {
      sqlite.exec("ROLLBACK");
      throw error;
    }
    if (row.kind === "owner") clearOwnerSessions();
    return page(
      "Password reset complete",
      `<p>Your password has been updated. ${row.kind === "owner" ? "Sign in with your new password." : "Restart the monitor agent and sign in with your new password."}</p>`,
    );
  };
}
export function configuredMailer(env = process.env) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return null;
  return async ({ email, link }) => {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [email],
        subject: "Reset your Legit Rental Hub password",
        text: `A password reset was requested for your account.\n\nOpen this link within 30 minutes:\n${link}\n\nIf you did not request this, ignore this email. Your password has not changed.`,
      }),
    });
    if (!response.ok) throw new Error("Email delivery failed");
  };
}
