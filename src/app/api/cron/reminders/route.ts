import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { purgeExpiredAuth } from "@/lib/auth/login";
import { appUrl, defaultDispatchDeps } from "@/lib/notifications";
import { generateShifts, sendDueReminders } from "@/lib/scheduling";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * Hourly job: sends shift reminders that are due and keeps 4 weeks of shifts
 * generated ahead, and clears out expired sign-in records. Vercel Cron sends `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: Request) {
  if (!authorized(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const db = getDb();
  const shiftsCreated = await generateShifts(db);
  const reminders = await sendDueReminders(db, defaultDispatchDeps(), new Date(), appUrl());
  await purgeExpiredAuth(db);
  return Response.json({ shiftsCreated, reminders });
}
