import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireMember } from "@/lib/auth/session";
import { canManageSchedule } from "@/lib/auth/permissions";
import { ApparatusEditor } from "@/components/apparatus-editor";

export default function AddApparatusPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading…</p>}>
      <AddApparatus />
    </Suspense>
  );
}

async function AddApparatus() {
  await connection();
  const me = await requireMember("/apparatus/new");
  if (!canManageSchedule(me)) redirect("/apparatus");
  return <ApparatusEditor />;
}
