import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "@/db";
import { requireMember } from "@/lib/auth/session";
import { canManageMembers } from "@/lib/auth/permissions";
import { MemberEditor } from "@/components/member-editor";

export default function AddMemberPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading…</p>}>
      <AddMember />
    </Suspense>
  );
}

async function AddMember() {
  await connection();
  const me = await requireMember("/members/new");
  if (!canManageMembers(me)) redirect("/members");
  return <MemberEditor db={getDb()} me={me} />;
}
