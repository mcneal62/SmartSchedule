import { and, eq, lt, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { notifications } from "@/db/schema";
import type { NotificationStore } from "./dispatcher";

/** A failed send may be retried by a later run up to this many attempts in total. */
export const MAX_ATTEMPTS = 3;

export function dbNotificationStore(db: DB): NotificationStore {
  return {
    async claim(input) {
      const rows = await db
        .insert(notifications)
        .values({ ...input, status: "pending" })
        .onConflictDoUpdate({
          target: notifications.dedupeKey,
          set: { status: "pending", attempts: sql`${notifications.attempts} + 1`, error: null },
          setWhere: and(eq(notifications.status, "failed"), lt(notifications.attempts, MAX_ATTEMPTS)),
        })
        .returning({ id: notifications.id });
      return rows[0]?.id ?? null;
    },
    async complete(id, result) {
      await db
        .update(notifications)
        .set({
          status: result.status,
          providerMessageId: result.providerMessageId ?? null,
          error: result.error ?? null,
          sentAt: result.status === "sent" ? new Date() : null,
        })
        .where(eq(notifications.id, id));
    },
  };
}
