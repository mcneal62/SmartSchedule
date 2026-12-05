import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { members, type Member } from "@/db/schema";

export const MEMBER_COOKIE = "ss_member";

/**
 * TEMPORARY: the member you are "acting as" is picked from a dropdown and kept
 * in a cookie. This is a stand-in until real sign-in is added; do not deploy
 * publicly without replacing it.
 */
export async function currentMember(): Promise<Member | null> {
  const id = Number((await cookies()).get(MEMBER_COOKIE)?.value);
  if (!Number.isInteger(id) || id <= 0) return null;
  const [m] = await getDb().select().from(members).where(eq(members.id, id));
  return m && m.active ? m : null;
}
