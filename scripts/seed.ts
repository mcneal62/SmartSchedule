/**
 * Seeds a demo department so the app is usable right away:
 *   npm run db:seed
 * Safe to run more than once; it only adds what is missing.
 */
import { sql } from "drizzle-orm";
import { getDb } from "../src/db";
import { apparatus, department, memberApparatus, members } from "../src/db/schema";
import { generateShifts, saveSeats } from "../src/lib/scheduling";
import { planAmbulanceSeats, planFireSeats, QUALIFICATION_KEYS } from "../src/lib/positions";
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
    const rigs = await db
      .insert(apparatus)
      .values([
        { name: "Engine 1", code: "E1", kind: "engine", description: "Pumper" },
        { name: "Ladder 1", code: "L1", kind: "ladder", description: "Rear-mount aerial" },
        { name: "Medic 1", code: "M1", kind: "medic", category: "ambulance" as const, description: "ALS ambulance" },
      ])
      .returning({ id: apparatus.id, category: apparatus.category });
    for (const rig of rigs) {
      await saveSeats(
        db,
        rig.id,
        rig.category === "ambulance"
          ? planAmbulanceSeats({ driver: "required", aide: "required", third: "none" })
          : planFireSeats({ ridingPositions: 4, driverRequired: true, officerRequired: true, requiredRear: 1 }),
      );
    }
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase() || null;

  if ((await db.select().from(members)).length === 0) {
    const all = QUALIFICATION_KEYS;
    const fire = ["officer", "driver_pump", "firefighter"];
    const created = await db
      .insert(members)
      .values([
        {
          name: process.env.SEED_ADMIN_NAME || "Admin User",
          role: "admin" as const,
          schedulingAccess: "admin" as const,
          email: adminEmail,
          platoon: "A",
          rank: "Lt",
          memberNumber: "10001107",
          positions: all,
        },
        { name: "Alex Rivera", role: "officer" as const, platoon: "A", rank: "FF", memberNumber: "10421042", positions: fire },
        { name: "Jordan Lee", platoon: "A", rank: "FF/EMT", memberNumber: "1215", positions: ["firefighter", "ems_driver", "aide"] },
        { name: "Sam Patel", platoon: "V", rank: "PM", memberNumber: "118842", positions: ["firefighter", "ems_driver", "aide", "third"] },
        { name: "Casey Morgan", platoon: "C", rank: "Capt", memberNumber: "20331033", positions: all },
      ])
      .returning({ id: members.id });
    const rigs = await db.select({ id: apparatus.id }).from(apparatus);
    await db
      .insert(memberApparatus)
      .values(created.flatMap((m) => rigs.map((r) => ({ memberId: m.id, apparatusId: r.id }))))
      .onConflictDoNothing();
  }

  // Makes sure SEED_ADMIN_EMAIL can sign in as an admin, even on an existing database.
  if (adminEmail) {
    const [existing] = await db.select().from(members).where(sql`lower(${members.email}) = ${adminEmail}`);
    if (existing) {
      if (existing.role !== "admin" || !existing.active) {
        await db
          .update(members)
          .set({ role: "admin", schedulingAccess: "admin", active: true })
          .where(sql`${members.id} = ${existing.id}`);
        console.log(`Made ${existing.name} (${adminEmail}) an admin.`);
      }
    } else {
      await db.insert(members).values({
        name: process.env.SEED_ADMIN_NAME || "Admin",
        role: "admin",
        schedulingAccess: "admin",
        email: adminEmail,
        positions: QUALIFICATION_KEYS,
      });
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
