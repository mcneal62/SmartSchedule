import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { apparatus } from "@/db/schema";
import { requireMember } from "@/lib/auth/session";
import { canManageSchedule } from "@/lib/auth/permissions";
import { seatsByApparatus } from "@/lib/scheduling";
import { ApparatusEditor } from "@/components/apparatus-editor";

export default function EditApparatusPage({ params }: PageProps<"/apparatus/[id]">) {
  return (
    <Suspense fallback={<p className="text-muted">Loading…</p>}>
      <EditApparatus params={params} />
    </Suspense>
  );
}

async function EditApparatus({ params }: { params: PageProps<"/apparatus/[id]">["params"] }) {
  await connection();
  const id = Number((await params).id);
  const me = await requireMember(`/apparatus/${id}`);
  if (!canManageSchedule(me)) redirect("/apparatus");
  if (!Number.isInteger(id) || id <= 0) notFound();
  const db = getDb();
  const [rig] = await db.select().from(apparatus).where(eq(apparatus.id, id));
  if (!rig) notFound();
  const seats = (await seatsByApparatus(db, [id])).get(id) ?? [];
  return <ApparatusEditor rig={rig} seats={seats} />;
}
