import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  enabled: integer("enabled").notNull().default(1),
  createdAt: text("created_at").notNull(),
});
export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    photoKey: text("photo_key").notNull(),
    createdAt: text("created_at").notNull(),
    lastSeen: text("last_seen"),
    deviceSerial: text("device_serial"),
    revoked: integer("revoked").notNull().default(0),
  },
  (t) => [index("sessions_user").on(t.userId)],
);
export const events = sqliteTable(
  "events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id),
    kind: text("kind").notNull(),
    clientId: integer("client_id").notNull(),
    deviceSerial: text("device_serial").notNull(),
    eventTime: text("event_time").notNull(),
    payload: text("payload").notNull(),
    receivedAt: text("received_at").notNull(),
  },
  (t) => [
    index("events_session").on(t.sessionId, t.eventTime),
    uniqueIndex("events_dedup").on(
      t.sessionId,
      t.kind,
      t.clientId,
      t.deviceSerial,
    ),
  ],
);
export const loginAttempts = sqliteTable("login_attempts", {
  key: text("key").primaryKey(),
  attempts: integer("attempts").notNull().default(0),
  windowStart: integer("window_start").notNull(),
});

export const ownerCredentials = sqliteTable("owner_credentials", {
  email: text("email").primaryKey(),
  passwordHash: text("password_hash").notNull(),
});
export const passwordResets = sqliteTable("password_resets", {
  tokenHash: text("token_hash").primaryKey(),
  kind: text("kind").notNull(),
  accountId: text("account_id").notNull(),
  passwordHash: text("password_hash").notNull(),
  expiresAt: integer("expires_at").notNull(),
});
export const passwordResetAttempts = sqliteTable("password_reset_attempts", {
  key: text("key").primaryKey(),
  attempts: integer("attempts").notNull(),
  windowStart: integer("window_start").notNull(),
});
