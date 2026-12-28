/**
 * Seeds a demo department so the app is usable right away:
 *   npm run db:seed
 * Safe to run more than once; it only adds what is missing.
 */
import { sql } from "drizzle-orm";
import { getDb } from "../src/db";
import { apparatus, department, members } from "../src/db/schema";
import { generateShifts } from "../src/lib/scheduling";
import { localDateString } from "../src/lib/time";

async function main() {
  const db = getDb();
  const timeZone = process.env.SEED_TIME_ZONE ?? "America/New_York";

  if ((await db.select().from(department)).length === 0) {
    await db.insert(department).values({
      name: process.env.SEED_DEPARTMENT_NAME ?? "Demo Fire Department",
      timeZone,
      rotation: "24-48",
      anchorDate: localDateString(new Date(), timeZone), // A shift today
      shiftStartTime: "07:00",
      reminderHoursBefore: 24,
    });
  }

  if ((await db.select().from(apparatus)).length === 0) {
    await db.insert(apparatus).values([
      { name: "Engine 1", kind: "engine", minStaffing: 3, maxStaffing: 4 },
      { name: "Ladder 1", kind: "ladder", minStaffing: 3, maxStaffing: 4 },
      { name: "Medic 1", kind: "medic", minStaffing: 2, maxStaffing: 2 },
    ]);
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase() || null;

  if ((await db.select().from(members)).length === 0) {
    await db.insert(members).values([
      { name: process.env.SEED_ADMIN_NAME || "Admin User", role: "admin", email: adminEmail, platoon: "A" },
      { name: "Alex Rivera", role: "officer", platoon: "A" },
      { name: "Jordan Lee", platoon: "A" },
      { name: "Sam Patel", platoon: "B" },
      { name: "Casey Morgan", platoon: "C" },
    ]);
  }

  // Makes sure SEED_ADMIN_EMAIL can sign in as an admin, even on an existing database.
  if (adminEmail) {
    const [existing] = await db.select().from(members).where(sql`lower(${members.email}) = ${adminEmail}`);
    if (existing) {
      if (existing.role !== "admin" || !existing.active) {
        await db.update(members).set({ role: "admin", active: true }).where(sql`${members.id} = ${existing.id}`);
        console.log(`Made ${existing.name} (${adminEmail}) an admin.`);
      }
    } else {
      await db.insert(members).values({ name: process.env.SEED_ADMIN_NAME || "Admin", role: "admin", email: adminEmail });
      console.log(`Added admin ${adminEmail}.`);
    }
  } else {
    console.log("Tip: set SEED_ADMIN_EMAIL to the email you'll sign in with, then run this again.");
  }

  const created = await generateShifts(db);
  console.log(`Seed complete. Created ${created} shifts.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
