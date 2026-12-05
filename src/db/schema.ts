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
  (t) => [uniqueIndex("members_email_unique").on(t.email)],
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

export type Member = typeof members.$inferSelect;
export type Apparatus = typeof apparatus.$inferSelect;
export type Shift = typeof shifts.$inferSelect;
export type Signup = typeof signups.$inferSelect;
export type Department = typeof department.$inferSelect;
