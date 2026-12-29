import Link from "next/link";
import type { Apparatus, ApparatusSeat } from "@/db/schema";
import { describeSeats } from "@/lib/positions";
import { ActionForm } from "./action-form";
import { RidingPositions } from "./riding-positions";
import { saveApparatus } from "@/app/actions";

export const APPARATUS_KINDS = ["engine", "ladder", "truck", "quint", "rescue", "tanker", "brush", "medic", "battalion", "utility"];

/**
 * Edit Apparatus (and Add New Apparatus): SmartHub's Edit Apparatus fields
 * that SmartSchedule uses, plus the SmartSchedule riding positions.
 */
export function ApparatusEditor({ rig, seats = [] }: { rig?: Apparatus; seats?: ApparatusSeat[] }) {
  const described = describeSeats(seats);
  const initial = {
    category: rig?.category ?? ("fire" as const),
    kind: rig?.kind ?? "engine",
    fire: seats.length ? described.fire : { ridingPositions: 4, driverRequired: true, officerRequired: true, requiredRear: 1 },
    ambulance: seats.length
      ? described.ambulance
      : { driver: "required" as const, aide: "required" as const, third: "none" as const },
  };
  return (
    <div className="mx-auto max-w-[520px] space-y-5">
      <div className="card space-y-5">
        <div className="flex items-center justify-between border-b border-line pb-4">
          <h1 className="font-heading text-xl">
            {rig ? (
              <>
                Edit Apparatus: <span className="text-brand">{rig.name}</span>
              </>
            ) : (
              "Add New Apparatus"
            )}
          </h1>
        </div>
        <ActionForm
          action={saveApparatus}
          submitLabel="Update"
          pendingLabel="Saving…"
          className="space-y-5"
          showSuccess={false}
          after={
            <Link href="/apparatus" className="btn-outline ml-3 inline-block">
              Cancel
            </Link>
          }
        >
          {rig && <input type="hidden" name="apparatusId" value={rig.id} />}
          <div>
            <label className="label" htmlFor="name">
              Vehicle Name: <span className="font-normal">* required</span>
            </label>
            <input className="input" id="name" name="name" required defaultValue={rig?.name} />
          </div>
          <div>
            <label className="label" htmlFor="code">
              Vehicle Code: <span className="font-normal">* required</span>
            </label>
            <input className="input" id="code" name="code" required maxLength={16} defaultValue={rig?.code ?? ""} />
            <p className="hint text-red-700">* Must match CAD data to subscribe and notify station users.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="kind">
                Type
              </label>
              <select className="input capitalize" id="kind" name="kind" defaultValue={rig?.kind ?? "engine"}>
                {[...new Set([...APPARATUS_KINDS, rig?.kind ?? "engine"])].map((k) => (
                  <option key={k} value={k} className="capitalize">
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="inService">
                Status
              </label>
              <select className="input" id="inService" name="inService" defaultValue={rig?.inService === false ? "no" : "yes"}>
                <option value="yes">In Service</option>
                <option value="no">Out of Service</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="description">
              Vehicle Description:
            </label>
            <textarea className="input" id="description" name="description" rows={2} defaultValue={rig?.description ?? ""} />
          </div>
          <div>
            <label className="label" htmlFor="oosNotes">
              OOS Notes:
            </label>
            <textarea className="input" id="oosNotes" name="oosNotes" rows={2} defaultValue={rig?.oosNotes ?? ""} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="scheduled" className="size-4 accent-brand" defaultChecked={rig?.scheduled ?? true} />
            Show on SmartSchedule (personnel can be scheduled on it)
          </label>
          <RidingPositions initial={initial} />
        </ActionForm>
      </div>
      <p className="text-xs text-muted">
        Show in Widget and the vehicle image stay in APS SmartHub.
      </p>
    </div>
  );
}
