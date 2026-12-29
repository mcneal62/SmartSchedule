import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { memberApparatus, members } from "@/db/schema";
import { requireMember } from "@/lib/auth/session";
import { canAssignRole, canManageMembers } from "@/lib/auth/permissions";
import { MemberEditor } from "@/components/member-editor";

export default function EditMemberPage({ params }: PageProps<"/members/[id]">) {
  return (
    <Suspense fallback={<p className="text-muted">Loading…</p>}>
      <EditMember params={params} />
    </Suspense>
  );
}

async function EditMember({ params }: { params: PageProps<"/members/[id]">["params"] }) {
  await connection();
  const id = Number((await params).id);
  const me = await requireMember(`/members/${id}`);
  if (!canManageMembers(me)) redirect("/members");
  if (!Number.isInteger(id) || id <= 0) notFound();
  const db = getDb();
  const [member] = await db.select().from(members).where(eq(members.id, id));
  if (!member) notFound();
  if (!canAssignRole(me.role, member.role)) redirect("/members"); // only admins edit officers and admins
  const rigs = await db
    .select({ apparatusId: memberApparatus.apparatusId })
    .from(memberApparatus)
    .where(eq(memberApparatus.memberId, id));
  return <MemberEditor db={db} me={me} member={member} memberApparatusIds={rigs.map((r) => r.apparatusId)} />;
}
