import { connection } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { members } from "@/db/schema";
import { actAsMember } from "@/app/actions";
import { currentMember } from "@/lib/current-member";

/** Temporary "acting as" switcher until sign-in exists. */
export async function MemberPicker() {
  await connection(); // per-request: reads the database and the clock
  const [me, all] = await Promise.all([
    currentMember(),
    getDb().select().from(members).where(eq(members.active, true)).orderBy(asc(members.name)),
  ]);
  return (
    <form action={actAsMember} className="flex items-center gap-2 text-sm">
      <label htmlFor="memberId" className="text-stone-300">
        Acting as
      </label>
      <select
        key={me?.id ?? "none"}
        id="memberId"
        name="memberId"
        defaultValue={me?.id ?? ""}
        className="rounded-md bg-stone-800 px-2 py-1 text-white"
      >
        <option value="">Nobody</option>
        {all.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
            {m.role !== "member" ? ` (${m.role})` : ""}
          </option>
        ))}
      </select>
      <button type="submit" className="rounded-md bg-stone-700 px-2 py-1 hover:bg-stone-600">
        Switch
      </button>
    </form>
  );
}
