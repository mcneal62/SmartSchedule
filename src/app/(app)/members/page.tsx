import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { getDb } from "@/db";
import { members, type Member } from "@/db/schema";
import { requireMember } from "@/lib/auth/session";
import { canAssignRole, canManageMembers, canSignUp, isScheduleAdmin } from "@/lib/auth/permissions";
import { getDepartment } from "@/lib/scheduling";
import { Avatar } from "@/components/avatar";
import { SearchIcon } from "@/components/icons";
import { TogglePill } from "@/components/toggle-pill";
import { cycleSchedulingAccess, toggleMemberActive } from "@/app/actions";

export default function MembersPage({ searchParams }: PageProps<"/members">) {
  return (
    <Suspense fallback={<p className="text-muted">Loading members…</p>}>
      <Members searchParams={searchParams} />
    </Suspense>
  );
}

const ROLE_LABEL = { member: "Member", officer: "Officer", admin: "Admin" } as const;
const SCHEDULING = {
  disabled: { label: "Disabled", className: "pill-neutral" },
  enabled: { label: "Enabled", className: "bg-status-green text-white" },
  admin: { label: "Admin", className: "pill-dark" },
} as const;

function matches(m: Member, q: string) {
  const hay = [m.name, m.email, m.phone, m.memberNumber, m.rank, m.platoon].filter(Boolean).join(" ").toLowerCase();
  return hay.includes(q);
}

/** Mirrors SmartHub's Station Member Management list, with SmartSchedule's Scheduling column. */
async function Members({ searchParams }: { searchParams: PageProps<"/members">["searchParams"] }) {
  await connection(); // per-request: reads the database and the clock
  const me = await requireMember("/members");
  if (!canSignUp(me) && !isScheduleAdmin(me)) redirect("/schedule");
  const q = String((await searchParams).q ?? "").trim().toLowerCase();
  const db = getDb();
  const [dept, all] = await Promise.all([getDepartment(db), db.select().from(members).orderBy(asc(members.name))]);
  const shown = q ? all.filter((m) => matches(m, q)) : all;
  const canEdit = canManageMembers(me);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Station Member Management</h1>
        {canEdit && (
          <Link href="/members/new" className="btn-outline">
            Add Member
          </Link>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-strong pb-5">
        <form role="search" className="relative w-full max-w-[220px]">
          <input
            name="q"
            defaultValue={q}
            placeholder="Search Table"
            aria-label="Search members"
            className="w-full rounded-full border border-line-strong bg-white py-1.5 pl-3 pr-8 text-xs focus:border-brand focus:outline-none"
          />
          <button type="submit" className="absolute right-2 top-1/2 -translate-y-1/2 text-muted" aria-label="Search">
            <SearchIcon size={16} />
          </button>
        </form>
        <p className="text-xs text-muted">
          Displaying {shown.length ? `1-${shown.length}` : "0"} of {all.length} items
        </p>
      </div>

      {canEdit && (
        <p className="text-sm text-subtle">
          *Click a name to edit the member. Status turns a member on or off. Scheduling has three states, changed with each
          click: Disabled (view the daily schedule only), Enabled (Scheduling Access) and Admin (Scheduling Administration:
          schedule and apparatus). Platoon V means volunteer.
        </p>
      )}

      <div className="hidden grid-cols-[72px_1.6fr_1fr_1.6fr_0.6fr_0.8fr_0.9fr_0.9fr_0.9fr] items-end gap-3 px-4 text-center text-sm font-bold lg:grid">
        <span>Photo</span>
        <span>
          Name and ID{canEdit && <span className="block text-[11px] font-normal text-brand">Click to edit</span>}
        </span>
        <span>Cell Phone</span>
        <span>Email</span>
        <span>Platoon</span>
        <span>Role</span>
        <span>
          Status{canEdit && <span className="block text-[11px] font-normal text-brand">Click to toggle</span>}
        </span>
        <span>Notifications</span>
        <span>
          Scheduling{canEdit && <span className="block text-[11px] font-normal text-brand">Click to change</span>}
        </span>
      </div>

      <ul className="space-y-4">
        {shown.map((m) => {
          const editable = canEdit && canAssignRole(me.role, m.role);
          const sched = SCHEDULING[m.schedulingAccess];
          const notify =
            [m.emailOptIn && m.email ? "Email" : null, m.smsOptIn && m.phone ? "SMS" : null].filter(Boolean).join(" + ") || "Off";
          const activeClass = m.active ? "bg-status-green text-white" : "bg-status-red text-white";
          return (
            <li
              key={m.id}
              className="grid grid-cols-[56px_1fr] items-center gap-x-3 gap-y-2 rounded-lg bg-white p-4 shadow-card lg:grid-cols-[72px_1.6fr_1fr_1.6fr_0.6fr_0.8fr_0.9fr_0.9fr_0.9fr] lg:text-center"
            >
              <span className="row-span-2 lg:row-span-1">
                <Avatar size={56} />
              </span>
              <span className="lg:text-left">
                {editable ? (
                  <Link href={`/members/${m.id}`} className="text-base text-brand hover:underline">
                    {m.name}
                  </Link>
                ) : (
                  <span className="text-base text-brand">{m.name}</span>
                )}
                {dept.showMemberIds && m.memberNumber && <span className="block text-xs text-muted">ID {m.memberNumber}</span>}
              </span>
              <span className="col-start-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm lg:contents">
                <span className="lg:block">{m.phone ?? "-"}</span>
                <span className="break-all lg:block">{m.email ?? "-"}</span>
                <span className="lg:block">
                  <span className="text-muted lg:hidden">Platoon </span>
                  {m.platoon ?? "-"}
                </span>
                <span className="lg:block">{ROLE_LABEL[m.role]}</span>
                <span className="lg:block">
                  {editable && m.id !== me.id ? (
                    <TogglePill
                      action={toggleMemberActive}
                      name="memberId"
                      value={m.id}
                      label={m.active ? "Active" : "In-Active"}
                      className={activeClass}
                      title={m.active ? "Turn this member off" : "Turn this member on"}
                    />
                  ) : (
                    <span className={`pill ${activeClass}`}>{m.active ? "Active" : "In-Active"}</span>
                  )}
                </span>
                <span className="lg:block">
                  <span className="text-muted lg:hidden">Notifications </span>
                  {notify}
                </span>
                <span className="lg:block">
                  {editable ? (
                    <TogglePill
                      action={cycleSchedulingAccess}
                      name="memberId"
                      value={m.id}
                      label={sched.label}
                      className={sched.className}
                      title="Change scheduling access"
                    />
                  ) : (
                    <span className={`pill ${sched.className}`}>{sched.label}</span>
                  )}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && <p className="text-sm text-muted">No members match.</p>}
    </div>
  );
}
