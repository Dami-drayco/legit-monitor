const encoder = new TextEncoder();
const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
const fromHex = (value) =>
  Uint8Array.from(value.match(/.{2}/g), (item) => parseInt(item, 16));
export async function hashPassword(
  password,
  salt = hex(crypto.getRandomValues(new Uint8Array(16))),
) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: fromHex(salt),
      iterations: 100000,
    },
    key,
    256,
  );
  return `pbkdf2$${salt}$${hex(bits)}`;
}
export async function verifyPassword(password, stored) {
  if (!/^pbkdf2\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(stored)) return false;
  const candidate = await hashPassword(password, stored.split("$")[1]);
  let diff = candidate.length ^ stored.length;
  for (let i = 0; i < stored.length; i++)
    diff |= candidate.charCodeAt(i) ^ stored.charCodeAt(i);
  return diff === 0;
}
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function requireText(value, name, max = 500) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new HttpError(400, `Invalid ${name}.`);
  return value;
}
export function photoBytes(value) {
  if (
    typeof value !== "string" ||
    !value.startsWith("data:image/jpeg;base64,") ||
    value.length > 2_800_000
  )
    throw new HttpError(
      400,
      "A JPEG verification photo up to 2 MB is required.",
    );
  let bytes;
  try {
    bytes = Uint8Array.from(atob(value.slice(23)), (char) =>
      char.charCodeAt(0),
    );
  } catch {
    throw new HttpError(400, "Invalid photo encoding.");
  }
  if (
    bytes.length < 4 ||
    bytes.length > 2_000_000 ||
    bytes[0] !== 255 ||
    bytes[1] !== 216 ||
    bytes.at(-2) !== 255 ||
    bytes.at(-1) !== 217
  )
    throw new HttpError(400, "Invalid JPEG photo.");
  return bytes;
}
const specs = {
  session_events: {
    kind: "session",
    time: "EventTimeUtc",
    strings: ["EventType"],
  },
  app_usage_events: {
    kind: "app",
    time: "StartTimeUtc",
    strings: ["AppName", "WindowTitle"],
  },
  browser_visit_events: {
    kind: "browser",
    time: "VisitTimeUtc",
    strings: ["Browser", "Url", "Domain", "Title"],
  },
};
export function parseEvents(body) {
  const rows = [];
  for (const [key, spec] of Object.entries(specs)) {
    const items = body[key] ?? [];
    if (!Array.isArray(items) || items.length > 1000)
      throw new HttpError(400, "Send at most 1000 events per category.");
    for (const row of items) {
      if (!row || !Number.isSafeInteger(row.Id) || row.Id < 1)
        throw new HttpError(400, "Invalid event ID.");
      requireText(row.SessionId, "session ID", 100);
      requireText(row.DeviceSerial, "device serial", 200);
      for (const name of [
        "DeviceBrand",
        "DeviceModel",
        "Hostname",
        "Username",
        ...spec.strings,
      ]) {
        if (
          typeof row[name] !== "string" ||
          row[name].length > (name === "Url" ? 16000 : 4000)
        )
          throw new HttpError(400, `Invalid ${name}.`);
      }
      requireText(row[spec.time], "event time", 100);
      if (!Number.isFinite(Date.parse(row[spec.time])))
        throw new HttpError(400, "Invalid event timestamp.");
      if (
        spec.kind === "app" &&
        row.EndTimeUtc != null &&
        !Number.isFinite(Date.parse(row.EndTimeUtc))
      )
        throw new HttpError(400, "Invalid app end time.");
      rows.push({ key, kind: spec.kind, time: row[spec.time], row });
    }
  }
  return rows;
}
