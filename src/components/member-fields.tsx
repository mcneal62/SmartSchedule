import type { Member, MemberRole, SchedulingAccess } from "@/db/schema";
import { QUALIFICATIONS } from "@/lib/positions";

export const RANKS = ["Chief", "DC", "BC", "Capt", "Lt", "Sgt", "FF", "FF/EMT", "FF/PM", "EMT", "PM", "Probie"];

export const SCHEDULING_LABEL: Record<SchedulingAccess, string> = {
  disabled: "Disabled (view the daily schedule only)",
  enabled: "Enabled (Scheduling Access)",
  admin: "Admin (Scheduling Administration: schedule and apparatus)",
};

const ROLE_LABEL: Record<MemberRole, string> = { member: "Member", officer: "Officer", admin: "Admin" };

/**
 * The member form fields, laid out like SmartHub's Edit Member Details:
 * General Information, Additional Qualifications and Access Level. Used to
 * add a member and to edit one.
 */
export function MemberFields({
  member,
  memberApparatusIds = [],
  platoons,
  apparatusList,
  roles,
  accessLevels,
}: {
  member?: Member;
  memberApparatusIds?: number[];
  platoons: string[];
  apparatusList: { id: number; name: string }[];
  roles: MemberRole[];
  accessLevels: SchedulingAccess[];
}) {
  const positions = new Set(member?.positions ?? []);
  const rigs = new Set(memberApparatusIds);
  return (
    <div className="space-y-6">
      <section className="card space-y-4">
        <h2 className="section-title border-b border-line pb-3 text-base">General Information</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-1">
            <label className="label" htmlFor="name">
              Name <span className="text-brand">*</span>
            </label>
            <input className="input" id="name" name="name" required defaultValue={member?.name} />
          </div>
          <div>
            <label className="label" htmlFor="rank">
              Rank
            </label>
            <input className="input" id="rank" name="rank" list="rank-options" defaultValue={member?.rank ?? ""} maxLength={16} />
            <datalist id="rank-options">
              {RANKS.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
            <p className="hint">Short form, shown on the dashboard: Lt, FF/EMT, PM.</p>
          </div>
          <div>
            <label className="label" htmlFor="platoon">
              Platoon (SmartSchedule)
            </label>
            <select className="input" id="platoon" name="platoon" defaultValue={member?.platoon ?? ""}>
              <option value="">None</option>
              {platoons.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
              <option value="V">V (volunteer)</option>
            </select>
            <p className="hint text-brand">Volunteers can sign up for any part of a shift.</p>
          </div>
          <div>
            <label className="label" htmlFor="email">
              Email (used to sign in)
            </label>
            <input
              className="input"
              id="email"
              name="email"
              type="email"
              autoCapitalize="none"
              defaultValue={member?.email ?? ""}
            />
          </div>
          <div>
            <label className="label" htmlFor="memberNumber">
              ID number
            </label>
            <input
              className="input"
              id="memberNumber"
              name="memberNumber"
              inputMode="numeric"
              pattern="\d{1,8}"
              maxLength={8}
              defaultValue={member?.memberNumber ?? ""}
            />
            <p className="hint">Up to 8 digits. Shown next to the name when ID numbers are on.</p>
          </div>
          <div>
            <label className="label" htmlFor="phone">
              Cell phone
            </label>
            <input className="input" id="phone" name="phone" type="tel" placeholder="+15551234567" defaultValue={member?.phone ?? ""} />
          </div>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="emailOptIn" className="accent-brand" defaultChecked={member?.emailOptIn ?? true} /> Email
            notifications
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="smsOptIn" className="accent-brand" defaultChecked={member?.smsOptIn ?? false} /> Text
            message notifications (member agreed to receive texts)
          </label>
        </div>
      </section>

      <section className="card space-y-4">
        <h2 className="section-title border-b border-line pb-3 text-base">Additional Qualifications</h2>
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Apparatus Qualifications</legend>
          {apparatusList.length === 0 ? (
            <p className="text-sm text-muted">No apparatus yet.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {apparatusList.map((a) => (
                <label key={a.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="apparatusIds" value={a.id} className="accent-brand" defaultChecked={rigs.has(a.id)} />
                  {a.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <fieldset className="border-t border-line pt-4">
          <legend className="mb-2 flex items-center gap-2 text-sm font-semibold">
            SmartSchedule Positions
            <span className="hint mt-0 font-normal text-brand">
              A member can sign up only for open positions checked here, on apparatus checked above.
            </span>
          </legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {QUALIFICATIONS.map((q) => (
              <label key={q.key} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="positions" value={q.key} className="accent-brand" defaultChecked={positions.has(q.key)} />
                {q.label}
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <section className="card space-y-4">
        <h2 className="section-title border-b border-line pb-3 text-base">Access Level</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="schedulingAccess">
              SmartSchedule
            </label>
            <select
              className="input"
              id="schedulingAccess"
              name="schedulingAccess"
              defaultValue={member?.schedulingAccess ?? "enabled"}
            >
              {accessLevels.map((a) => (
                <option key={a} value={a}>
                  {SCHEDULING_LABEL[a]}
                </option>
              ))}
            </select>
            <p className="hint">Scheduling Administration manages the schedule and apparatus, not members.</p>
          </div>
          <div>
            <label className="label" htmlFor="role">
              Member administration
            </label>
            <select className="input" id="role" name="role" defaultValue={member?.role ?? "member"}>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
            <p className="hint">Officers and admins add and edit members.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
