import { connection } from "next/server";
import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { getDb } from "@/db";
import { members } from "@/db/schema";
import { currentMember } from "@/lib/current-member";
import { getDepartment } from "@/lib/scheduling";
import { isRotationKey, platoonsFor } from "@/lib/rotations";
import { ActionForm } from "@/components/action-form";
import { addMember } from "../actions";

export default function MembersPage() {
  return (
    <Suspense fallback={<p className="text-stone-500">Loading members…</p>}>
      <Members />
    </Suspense>
  );
}

async function Members() {
  await connection(); // per-request: reads the database and the clock
  const db = getDb();
  const [me, dept, all] = await Promise.all([
    currentMember(),
    getDepartment(db),
    db.select().from(members).orderBy(asc(members.name)),
  ]);
  const platoons = isRotationKey(dept.rotation) ? platoonsFor(dept.rotation) : [];
  const canEdit = me && me.role !== "member";

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Members</h1>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-xs uppercase text-stone-500">
            <tr>
              <th className="px-4 py-2">Name</th>
              <th className="px-4 py-2">Platoon</th>
              <th className="px-4 py-2">Role</th>
              <th className="px-4 py-2">Notifications</th>
            </tr>
          </thead>
          <tbody>
            {all.map((m) => (
              <tr key={m.id} className="border-t border-stone-100">
                <td className="px-4 py-2 font-medium">{m.name}</td>
                <td className="px-4 py-2">{m.platoon ?? "—"}</td>
                <td className="px-4 py-2 capitalize">{m.role}</td>
                <td className="px-4 py-2 text-xs text-stone-600">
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
        <section className="card">
          <h2 className="mb-3 font-semibold">Add member</h2>
          <ActionForm action={addMember} submitLabel="Add member" className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="name">Name</label>
              <input className="input" id="name" name="name" required />
            </div>
            <div>
              <label className="label" htmlFor="email">Email</label>
              <input className="input" id="email" name="email" type="email" />
            </div>
            <div>
              <label className="label" htmlFor="phone">Mobile phone</label>
              <input className="input" id="phone" name="phone" type="tel" placeholder="+15551234567" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="platoon">Platoon</label>
                <select className="input" id="platoon" name="platoon" defaultValue="">
                  <option value="">None</option>
                  {platoons.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="role">Role</label>
                <select className="input" id="role" name="role" defaultValue="member">
                  <option value="member">Member</option>
                  <option value="officer">Officer</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="emailOptIn" defaultChecked /> Email notifications
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="smsOptIn" /> Text message notifications (member agreed to receive texts)
            </label>
          </ActionForm>
        </section>
      ) : (
        <p className="text-sm text-stone-500">Officers and admins can add members.</p>
      )}
    </div>
  );
}
