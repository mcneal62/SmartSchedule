import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "@/db";
import { requireMember } from "@/lib/auth/session";
import { isScheduleAdmin } from "@/lib/auth/permissions";
import { getDepartment } from "@/lib/scheduling";
import { clientTypeFrom } from "@/lib/navigation";
import { ActionForm } from "@/components/action-form";
import { ToggleSwitch } from "@/components/toggle-switch";
import { saveDisplaySettings } from "@/app/actions";

export default function AdminPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading…</p>}>
      <Admin />
    </Suspense>
  );
}

function Preview({ title, showId }: { title: string; showId: boolean }) {
  const rows = [
    ["Capt", "Casey Morgan", "20331033"],
    ["FF", "Alex Rivera", "10421042"],
  ];
  return (
    <div className="rounded bg-line p-4">
      <p className="mb-2 text-xs text-muted">{title}</p>
      {rows.map(([rank, name, id]) => (
        <p key={name} className="flex items-center gap-3 py-1.5 text-sm">
          <span className="w-12">
            <span className="pill pill-neutral">{rank}</span>
          </span>
          <span className="text-subtle">{name}</span>
          {showId && <span className="text-xs text-muted">ID {id}</span>}
        </p>
      ))}
    </div>
  );
}

/** SmartSchedule Admin: settings only SmartSchedule Admins see. */
async function Admin() {
  await connection();
  const me = await requireMember("/admin");
  if (!isScheduleAdmin(me)) redirect("/");
  const dept = await getDepartment(getDb());
  const scheduling = clientTypeFrom(process.env.SMARTHUB_CLIENT) === "scheduling";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">SmartSchedule Admin</h1>
        <p className="mt-1 text-sm text-muted">
          Settings for SmartSchedule at {dept.name}. Only SmartSchedule Admins see this page.
        </p>
      </div>
      <ActionForm action={saveDisplaySettings} submitLabel="Save changes" className="space-y-6">
        <section className="card space-y-4">
          <h2 className="section-title border-b border-line pb-3">Display</h2>
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
            <div className="max-w-2xl">
              <p className="text-sm font-bold">Show member ID numbers</p>
              <p className="text-sm text-subtle">
                Shows each member&apos;s ID number (up to 8 digits) next to their name on the dashboard, the schedule and the
                member lists. Turn it off to hide ID numbers everywhere in SmartSchedule.
              </p>
            </div>
            <ToggleSwitch name="showMemberIds" defaultChecked={dept.showMemberIds} label="Show member ID numbers" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Preview title="Preview with ID numbers on" showId />
            <Preview title="Preview with ID numbers off" showId={false} />
          </div>
        </section>
        <section className="card space-y-2">
          <h2 className="section-title">More settings</h2>
          <p className="text-sm text-subtle">
            Rotation, shift start time, time zone and reminder timing are on{" "}
            <Link href="/shift-setup" className="text-brand hover:underline">
              {scheduling ? "Shift Setup" : "SmartSchedule shift settings"}
            </Link>
            .
          </p>
        </section>
      </ActionForm>
    </div>
  );
}
