import Link from "next/link";
import { signOut } from "@/app/login/actions";
import { currentMember } from "@/lib/auth/session";

/** Header: who is signed in, with a sign-out button, or a sign-in link. */
export async function UserMenu() {
  const me = await currentMember();
  if (!me) {
    return (
      <Link href="/login" className="rounded-full bg-stone-700 px-3 py-1 text-sm hover:bg-stone-600">
        Sign in
      </Link>
    );
  }
  return (
    <form action={signOut} className="flex items-center gap-2 text-sm">
      <span className="text-stone-300">
        {me.name}
        {me.role !== "member" && (
          <span className="ml-1 rounded-full bg-stone-700 px-2 py-0.5 text-xs capitalize text-white">{me.role}</span>
        )}
      </span>
      <button type="submit" className="rounded-full bg-stone-700 px-3 py-1 hover:bg-stone-600">
        Sign out
      </button>
    </form>
  );
}
