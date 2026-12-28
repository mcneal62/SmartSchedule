import { sql } from "drizzle-orm";
import {
  boolean,
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const memberRole = pgEnum("member_role", ["member", "officer", "admin"]);
export const notificationChannel = pgEnum("notification_channel", ["email", "sms"]);
export const notificationKind = pgEnum("notification_kind", [
  "signup_confirmed",
  "signup_cancelled",
  "shift_reminder",
  "understaffed_alert",
]);
export const notificationStatus = pgEnum("notification_status", [
  "pending",
  "sent",
  "failed",
  "skipped",
]);

/** Single-row department settings: rotation, local time zone, reminder lead time. */
export const department = pgTable("department", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  timeZone: text("time_zone").notNull().default("America/New_York"),
  rotation: text("rotation").notNull().default("24-48"),
  anchorDate: text("anchor_date").notNull(), // YYYY-MM-DD when day 1 of the cycle falls
  shiftStartTime: text("shift_start_time").notNull().default("07:00"),
  reminderHoursBefore: integer("reminder_hours_before").notNull().default(24),
});

export const members = pgTable(
  "members",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"), // E.164, e.g. +15551234567
    platoon: text("platoon"),
    role: memberRole("role").notNull().default("member"),
    emailOptIn: boolean("email_opt_in").notNull().default(true),
    smsOptIn: boolean("sms_opt_in").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Emails are matched case-insensitively at sign-in, so they must be unique that way too.
  (t) => [uniqueIndex("members_email_unique").on(sql`lower(${t.email})`)],
);

export const apparatus = pgTable("apparatus", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(), // e.g. "Engine 1"
  kind: text("kind").notNull().default("engine"), // engine, ladder, rescue, medic, tanker...
  minStaffing: integer("min_staffing").notNull().default(3),
  maxStaffing: integer("max_staffing").notNull().default(4),
  inService: boolean("in_service").notNull().default(true),
});

export const shifts = pgTable(
  "shifts",
  {
    id: serial("id").primaryKey(),
    apparatusId: integer("apparatus_id")
      .notNull()
      .references(() => apparatus.id, { onDelete: "cascade" }),
    platoon: text("platoon").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("shifts_apparatus_start_unique").on(t.apparatusId, t.startsAt),
    index("shifts_starts_at_idx").on(t.startsAt),
  ],
);

export const signups = pgTable(
  "signups",
  {
    id: serial("id").primaryKey(),
    shiftId: integer("shift_id")
      .notNull()
      .references(() => shifts.id, { onDelete: "cascade" }),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (t) => [
    // A member can hold at most one active seat on a shift.
    uniqueIndex("signups_active_unique")
      .on(t.shiftId, t.memberId)
      .where(sql`${t.cancelledAt} is null`),
  ],
);

/**
 * Every notification attempt. `dedupeKey` is unique, so a reminder or alert
 * is never sent twice even if the cron job runs again or overlaps.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    dedupeKey: text("dedupe_key").notNull(),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    shiftId: integer("shift_id").references(() => shifts.id, { onDelete: "set null" }),
    kind: notificationKind("kind").notNull(),
    channel: notificationChannel("channel").notNull(),
    status: notificationStatus("status").notNull().default("pending"),
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("notifications_dedupe_unique").on(t.dedupeKey)],
);

/**
 * One sign-in request: an emailed link and a 6-digit code that share a row.
 * Only hashes are stored, so a database leak can't be used to sign in. Each
 * row works once and expires after 15 minutes.
 */
export const loginTokens = pgTable(
  "login_tokens",
  {
    id: serial("id").primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    codeHash: text("code_hash").notNull(),
    /** Wrong codes entered against this request. */
    attempts: integer("attempts").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("login_tokens_token_hash_unique").on(t.tokenHash),
    index("login_tokens_member_created_idx").on(t.memberId, t.createdAt),
  ],
);

/** A signed-in browser. The cookie holds a random token; only its hash is stored here. */
export const sessions = pgTable(
  "sessions",
  {
    id: serial("id").primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("sessions_token_hash_unique").on(t.tokenHash),
    index("sessions_member_idx").on(t.memberId),
  ],
);

/**
 * Links a member to an account at an outside sign-in service (single sign-on),
 * such as a department portal. `provider` names the service and `subject` is
 * that service's stable id for the person. Empty until a provider is added.
 */
export const memberIdentities = pgTable(
  "member_identities",
  {
    id: serial("id").primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    subject: text("subject").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("member_identities_provider_subject_unique").on(t.provider, t.subject),
    uniqueIndex("member_identities_member_provider_unique").on(t.memberId, t.provider),
  ],
);

export type Member = typeof members.$inferSelect;
export type MemberRole = Member["role"];
export type Apparatus = typeof apparatus.$inferSelect;
export type Shift = typeof shifts.$inferSelect;
export type Signup = typeof signups.$inferSelect;
export type Department = typeof department.$inferSelect;
