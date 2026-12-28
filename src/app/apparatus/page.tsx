import { connection } from "next/server";
import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { getDb } from "@/db";
import { apparatus } from "@/db/schema";
import { requireMember } from "@/lib/auth/session";
import { canManageSchedule } from "@/lib/auth/permissions";
import { getDepartment } from "@/lib/scheduling";
import { isRotationKey, ROTATIONS } from "@/lib/rotations";
import { ActionForm } from "@/components/action-form";
import { addApparatus, generateUpcomingShifts } from "../actions";

export default function ApparatusPage() {
  return (
    <Suspense fallback={<p className="text-stone-500">Loading apparatus…</p>}>
      <ApparatusList />
    </Suspense>
  );
}

async function ApparatusList() {
  await connection(); // per-request: reads the database and the clock
  const me = await requireMember("/apparatus");
  const db = getDb();
  const [dept, rigs] = await Promise.all([
    getDepartment(db),
    db.select().from(apparatus).orderBy(asc(apparatus.name)),
  ]);
  const canEdit = canManageSchedule(me.role);
  const rotation = isRotationKey(dept.rotation) ? ROTATIONS[dept.rotation].label : dept.rotation;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Apparatus</h1>
        <p className="text-sm text-stone-500">
          Rotation: {rotation} · shifts start {dept.shiftStartTime} · reminders {dept.reminderHoursBefore}h before
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {rigs.map((r) => (
          <div key={r.id} className="card">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">{r.name}</h2>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                  r.inService ? "bg-green-100 text-green-800" : "bg-stone-200 text-stone-600"
                }`}
              >
                {r.inService ? "In service" : "Out of service"}
              </span>
            </div>
            <p className="mt-1 text-sm text-stone-600">
              <span className="capitalize">{r.kind}</span> · minimum {r.minStaffing} · {r.maxStaffing} seats
            </p>
          </div>
        ))}
      </div>

      {canEdit && (
        <>
          <section className="card">
            <h2 className="mb-3 font-semibold">Add apparatus</h2>
            <ActionForm action={addApparatus} submitLabel="Add apparatus" className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="label" htmlFor="name">Name</label>
                <input className="input" id="name" name="name" placeholder="Engine 1" required />
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor="kind">Type</label>
                <select className="input" id="kind" name="kind" defaultValue="engine">
                  {["engine", "ladder", "rescue", "medic", "tanker", "brush", "battalion"].map((k) => (
                    <option key={k} value={k} className="capitalize">{k}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="minStaffing">Minimum staffing</label>
                <input className="input" id="minStaffing" name="minStaffing" type="number" min={1} max={12} defaultValue={3} />
              </div>
              <div>
                <label className="label" htmlFor="maxStaffing">Seats</label>
                <input className="input" id="maxStaffing" name="maxStaffing" type="number" min={1} max={12} defaultValue={4} />
              </div>
            </ActionForm>
          </section>
          <ActionForm
            action={generateUpcomingShifts}
            submitLabel="Create shifts for the next 4 weeks"
            pendingLabel="Creating…"
            buttonClassName="btn-secondary"
            className="flex flex-wrap items-center gap-3"
          />
        </>
      )}
    </div>
  );
}
