import Link from "next/link";
import { asc } from "drizzle-orm";
import type { DB } from "@/db";
import { apparatus, type Member } from "@/db/schema";
import { assignableRoles, assignableSchedulingAccess } from "@/lib/auth/permissions";
import { getDepartment } from "@/lib/scheduling";
import { isRotationKey, platoonsFor } from "@/lib/rotations";
import { ActionForm } from "./action-form";
import { MemberFields } from "./member-fields";
import { addMember, updateMember } from "@/app/actions";

/** Add Member and Edit Member Details: the same form, like SmartHub's. */
export async function MemberEditor({
  db,
  me,
  member,
  memberApparatusIds = [],
}: {
  db: DB;
  me: Member;
  member?: Member;
  memberApparatusIds?: number[];
}) {
  const [dept, rigs] = await Promise.all([
    getDepartment(db),
    db.select({ id: apparatus.id, name: apparatus.name }).from(apparatus).orderBy(asc(apparatus.name)),
  ]);
  const platoons = isRotationKey(dept.rotation) ? platoonsFor(dept.rotation) : [];
  // Keep the member's current role and access in the lists so the form shows them.
  const roles = [...new Set([...assignableRoles(me.role), ...(member ? [member.role] : [])])];
  const access = [...new Set([...assignableSchedulingAccess(me), ...(member ? [member.schedulingAccess] : [])])];

  return (
    <div className="space-y-5">
      <h1 className="page-title border-b border-line-strong pb-4">{member ? "Edit Member Details" : "Add Member"}</h1>
      <ActionForm
        action={member ? updateMember : addMember}
        submitLabel={member ? "Update Details" : "Add Member"}
        className="space-y-6"
        buttonClassName="btn-primary"
        showSuccess={false}
        after={
          <Link href="/members" className="btn-outline ml-3 inline-block">
            Cancel
          </Link>
        }
      >
        {member && <input type="hidden" name="memberId" value={member.id} />}
        <MemberFields
          member={member}
          memberApparatusIds={memberApparatusIds}
          platoons={platoons}
          apparatusList={rigs}
          roles={roles}
          accessLevels={access}
        />
      </ActionForm>
    </div>
  );
}
