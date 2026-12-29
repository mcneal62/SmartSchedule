import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { getDb } from "@/db";
import { apparatus } from "@/db/schema";
import { requireMember } from "@/lib/auth/session";
import { canManageSchedule, canSignUp } from "@/lib/auth/permissions";
import { seatLabel } from "@/lib/positions";
import { seatsByApparatus } from "@/lib/scheduling";
import { TruckIcon } from "@/components/icons";
import { TogglePill } from "@/components/toggle-pill";
import { DeleteButton } from "@/components/delete-button";
import { deleteApparatus, toggleApparatusScheduled, toggleApparatusService } from "@/app/actions";

export default function ApparatusPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading apparatus…</p>}>
      <ApparatusList />
    </Suspense>
  );
}

const service = (on: boolean) => (on ? "bg-status-green text-white" : "bg-status-red text-white");
const shown = (on: boolean) => (on ? "bg-status-green text-white" : "pill-neutral");

/** Mirrors SmartHub's Apparatus Status Management page, with a SmartSchedule Show/Hide column. */
async function ApparatusList() {
  await connection(); // per-request: reads the database and the clock
  const me = await requireMember("/apparatus");
  const canEdit = canManageSchedule(me);
  if (!canSignUp(me) && !canEdit) redirect("/schedule");
  const db = getDb();
  const rigs = await db.select().from(apparatus).orderBy(asc(apparatus.name));
  const seats = await seatsByApparatus(db, rigs.map((r) => r.id));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Apparatus Status Management</h1>
        {canEdit && (
          <Link href="/apparatus/new" className="btn-outline">
            Add New Apparatus
          </Link>
        )}
      </div>
      <p className="text-sm text-subtle">
        *SmartSchedule: Show puts the unit on the SmartSchedule list so personnel can be scheduled on it. Hide takes it off
        that list; it stays in SmartHub for alerting and status.
      </p>

      {rigs.length === 0 && <p className="card text-sm text-subtle">No apparatus yet.</p>}

      <div className="card overflow-x-auto p-0 sm:p-5">
        <table className="hidden w-full text-sm md:table">
          <thead>
            <tr className="border-b border-line text-left font-bold">
              <th className="px-3 py-3">Image</th>
              <th className="px-3 py-3">Unit Name</th>
              <th className="px-3 py-3">Unit ID</th>
              <th className="px-3 py-3">
                Description
                <span className="block text-[11px] font-normal text-brand">* Out of service notes in red</span>
              </th>
              <th className="px-3 py-3">
                Status{canEdit && <span className="block text-[11px] font-normal text-brand">*Click to toggle</span>}
              </th>
              <th className="px-3 py-3">
                SmartSchedule
                {canEdit && <span className="block text-[11px] font-normal text-brand">*Click to toggle</span>}
              </th>
              {canEdit && <th className="px-3 py-3">Edit</th>}
              {canEdit && <th className="px-3 py-3">Delete</th>}
            </tr>
          </thead>
          <tbody>
            {rigs.map((r) => (
              <tr key={r.id} className={`border-b border-line ${r.scheduled ? "" : "bg-background"}`}>
                <td className="px-3 py-4">
                  <span className="inline-flex rounded bg-line-strong px-3 py-1.5 text-subtle">
                    <TruckIcon size={18} />
                  </span>
                </td>
                <td className="px-3 py-4 text-base">
                  {r.name}
                  <span className="block text-xs text-muted">
                    {(seats.get(r.id) ?? []).map((s) => `${seatLabel(s.position, r.kind)}${s.required ? "*" : ""}`).join(" · ")}
                  </span>
                </td>
                <td className="px-3 py-4">{r.code ?? "-"}</td>
                <td className={`px-3 py-4 ${!r.inService && r.oosNotes ? "text-brand" : ""}`}>
                  {!r.inService && r.oosNotes ? r.oosNotes : (r.description ?? "")}
                </td>
                <td className="px-3 py-4">
                  {canEdit ? (
                    <TogglePill
                      action={toggleApparatusService}
                      name="apparatusId"
                      value={r.id}
                      label={r.inService ? "In Service" : "Out of Service"}
                      className={service(r.inService)}
                      title="Change status"
                    />
                  ) : (
                    <span className={`pill ${service(r.inService)}`}>{r.inService ? "In Service" : "Out of Service"}</span>
                  )}
                </td>
                <td className="px-3 py-4">
                  {canEdit ? (
                    <TogglePill
                      action={toggleApparatusScheduled}
                      name="apparatusId"
                      value={r.id}
                      label={r.scheduled ? "Show" : "Hide"}
                      className={shown(r.scheduled)}
                      title="Show or hide on SmartSchedule"
                    />
                  ) : (
                    <span className={`pill ${shown(r.scheduled)}`}>{r.scheduled ? "Show" : "Hide"}</span>
                  )}
                </td>
                {canEdit && (
                  <td className="px-3 py-4">
                    <Link href={`/apparatus/${r.id}`} className="text-brand hover:underline">
                      Edit
                    </Link>
                  </td>
                )}
                {canEdit && (
                  <td className="px-3 py-4">
                    <DeleteButton
                      action={deleteApparatus}
                      name="apparatusId"
                      value={r.id}
                      confirmText={`Delete ${r.name} and its shifts? This can't be undone.`}
                    />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>

        {/* Phone: one card per unit. */}
        <ul className="divide-y divide-line md:hidden">
          {rigs.map((r) => (
            <li key={r.id} className={`space-y-2 p-4 ${r.scheduled ? "" : "bg-background"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-bold">
                  {r.name} <span className="text-xs font-normal text-muted">{r.code}</span>
                </span>
                {canEdit && (
                  <Link href={`/apparatus/${r.id}`} className="text-sm text-brand">
                    Edit
                  </Link>
                )}
              </div>
              {(r.description || r.oosNotes) && (
                <p className={`text-sm ${!r.inService && r.oosNotes ? "text-brand" : "text-subtle"}`}>
                  {!r.inService && r.oosNotes ? r.oosNotes : r.description}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {canEdit ? (
                  <>
                    <TogglePill
                      action={toggleApparatusService}
                      name="apparatusId"
                      value={r.id}
                      label={r.inService ? "In Service" : "Out of Service"}
                      className={service(r.inService)}
                      title="Change status"
                    />
                    <TogglePill
                      action={toggleApparatusScheduled}
                      name="apparatusId"
                      value={r.id}
                      label={r.scheduled ? "SmartSchedule: Show" : "SmartSchedule: Hide"}
                      className={shown(r.scheduled)}
                      title="Show or hide on SmartSchedule"
                    />
                  </>
                ) : (
                  <>
                    <span className={`pill ${service(r.inService)}`}>{r.inService ? "In Service" : "Out of Service"}</span>
                    <span className={`pill ${shown(r.scheduled)}`}>SmartSchedule: {r.scheduled ? "Show" : "Hide"}</span>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-xs text-muted">* Required riding position.</p>
    </div>
  );
}
