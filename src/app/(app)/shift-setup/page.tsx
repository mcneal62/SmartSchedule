import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "@/db";
import { requireMember } from "@/lib/auth/session";
import { canManageSchedule, canSignUp } from "@/lib/auth/permissions";
import { getDepartment } from "@/lib/scheduling";
import { ROTATIONS } from "@/lib/rotations";
import { ActionForm } from "@/components/action-form";
import { saveShiftSetup } from "@/app/actions";

export default function ShiftSetupPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading…</p>}>
      <ShiftSetup />
    </Suspense>
  );
}

const TIME_ZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
];

/** Department shift settings: rotation, start time, time zone and reminders. */
async function ShiftSetup() {
  await connection();
  const me = await requireMember("/shift-setup");
  const canEdit = canManageSchedule(me);
  if (!canSignUp(me) && !canEdit) redirect("/schedule");
  const dept = await getDepartment(getDb());
  const zones = [...new Set([dept.timeZone, ...TIME_ZONES])];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Shift Setup</h1>
        <p className="mt-1 text-sm text-muted">
          {canEdit
            ? "Changing the rotation or timing rebuilds future shifts that nobody has signed up for. Shifts with signups stay as they are."
            : "Only officers, admins and SmartSchedule Admins can change these."}
        </p>
      </div>
      <ActionForm action={saveShiftSetup} submitLabel="Save changes" className="space-y-6" buttonClassName={canEdit ? "btn-primary" : "hidden"}>
        <fieldset disabled={!canEdit} className="card grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="name">
              Department name
            </label>
            <input className="input" id="name" name="name" required defaultValue={dept.name} />
          </div>
          <div>
            <label className="label" htmlFor="rotation">
              Rotation
            </label>
            <select className="input" id="rotation" name="rotation" defaultValue={dept.rotation}>
              {Object.entries(ROTATIONS).map(([key, r]) => (
                <option key={key} value={key}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="anchorDate">
              Day 1 of the rotation falls on
            </label>
            <input className="input" id="anchorDate" name="anchorDate" type="date" required defaultValue={dept.anchorDate} />
            <p className="hint">Any date when the first platoon in the rotation (usually A) works.</p>
          </div>
          <div>
            <label className="label" htmlFor="shiftStartTime">
              Shift start time
            </label>
            <input className="input" id="shiftStartTime" name="shiftStartTime" type="time" required defaultValue={dept.shiftStartTime} />
          </div>
          <div>
            <label className="label" htmlFor="timeZone">
              Time zone
            </label>
            <select className="input" id="timeZone" name="timeZone" defaultValue={dept.timeZone}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="reminderHoursBefore">
              Shift reminder, hours before
            </label>
            <input
              className="input"
              id="reminderHoursBefore"
              name="reminderHoursBefore"
              type="number"
              min={1}
              max={168}
              required
              defaultValue={dept.reminderHoursBefore}
            />
          </div>
        </fieldset>
      </ActionForm>
    </div>
  );
}
