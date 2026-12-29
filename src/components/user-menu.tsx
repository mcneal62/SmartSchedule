import Link from "next/link";
import { signOut } from "@/app/login/actions";
import { currentMember } from "@/lib/auth/session";

const ROLE_LABEL = { member: "Member", officer: "Officer", admin: "Admin" } as const;

/** Top bar, right side: who is signed in, the department, and the sign-out chip. */
export async function UserMenu({ department }: { department: string }) {
  const me = await currentMember();
  return (
    <div className="flex items-center gap-4">
      <div className="hidden min-w-0 flex-col items-end text-right sm:flex">
        {me && (
          <span className="truncate text-xs text-muted">
            {me.name} · {ROLE_LABEL[me.role]}
          </span>
        )}
        <span className="truncate font-heading text-xl leading-7">{department}</span>
      </div>
      {me ? (
        <form action={signOut}>
          <button type="submit" className="chip">
            Sign out
          </button>
        </form>
      ) : (
        <Link href="/login" className="chip">
          Sign in
        </Link>
      )}
    </div>
  );
}
