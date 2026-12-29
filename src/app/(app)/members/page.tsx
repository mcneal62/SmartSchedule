import { connection } from "next/server";
import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { getDb } from "@/db";
import { apparatus, members } from "@/db/schema";
import { requireMember } from "@/lib/auth/session";
import { assignableRoles, assignableSchedulingAccess, canManageMembers } from "@/lib/auth/permissions";
import { getDepartment } from "@/lib/scheduling";
import { isRotationKey, platoonsFor } from "@/lib/rotations";
import { ActionForm } from "@/components/action-form";
import { MemberFields } from "@/components/member-fields";
import { MemberName } from "@/components/member-name";
import { SchedulingPill } from "@/components/scheduling-pill";
import { addMember } from "@/app/actions";

export default function MembersPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading members…</p>}>
      <Members />
    </Suspense>
  );
}

async function Members() {
  await connection(); // per-request: reads the database and the clock
  const me = await requireMember("/members");
  const db = getDb();
  const [dept, all, rigs] = await Promise.all([
    getDepartment(db),
    db.select().from(members).orderBy(asc(members.name)),
    db.select({ id: apparatus.id, name: apparatus.name }).from(apparatus).orderBy(asc(apparatus.name)),
  ]);
  const platoons = isRotationKey(dept.rotation) ? platoonsFor(dept.rotation) : [];
  const canEdit = canManageMembers(me);

  return (
    <div className="space-y-6">
      <h1 className="page-title">Members</h1>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-background text-left text-xs uppercase text-muted">
            <tr>
              <th className="px-4 py-2">Name and ID</th>
              <th className="px-4 py-2">Rank</th>
              <th className="px-4 py-2">Platoon</th>
              <th className="px-4 py-2">Role</th>
              <th className="px-4 py-2">Scheduling</th>
              <th className="px-4 py-2">Notifications</th>
            </tr>
          </thead>
          <tbody>
            {all.map((m) => (
              <tr key={m.id} className="border-t border-line">
                <td className="px-4 py-2 font-medium">
                  <MemberName name={m.name} memberNumber={m.memberNumber} showId={dept.showMemberIds} />
                </td>
                <td className="px-4 py-2">{m.rank ?? "—"}</td>
                <td className="px-4 py-2">{m.platoon ?? "—"}</td>
                <td className="px-4 py-2 capitalize">{m.role}</td>
                <td className="px-4 py-2">
                  <SchedulingPill access={m.schedulingAccess} />
                </td>
                <td className="px-4 py-2 text-xs text-subtle">
                  {[m.emailOptIn && m.email ? "Email" : null, m.smsOptIn && m.phone ? "SMS" : null]
                    .filter(Boolean)
                    .join(" + ") || "Off"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canEdit ? (
        <section className="space-y-4">
          <h2 className="section-title">Add member</h2>
          <ActionForm action={addMember} submitLabel="Add member" className="space-y-4">
            <MemberFields
              platoons={platoons}
              apparatusList={rigs}
              roles={assignableRoles(me.role)}
              accessLevels={assignableSchedulingAccess(me)}
            />
          </ActionForm>
        </section>
      ) : (
        <p className="text-sm text-muted">Officers and admins can add members.</p>
      )}
    </div>
  );
}
