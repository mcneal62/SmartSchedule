import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { requireMember } from "@/lib/auth/session";
import { getDepartment, listUpcomingShifts, type ShiftView } from "@/lib/scheduling";
import { localDateString } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { cancelShiftSignup, signUpForShift } from "@/app/actions";

export default function SchedulePage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading schedule…</p>}>
      <Schedule />
    </Suspense>
  );
}

async function Schedule() {
  await connection(); // per-request: reads the database and the clock
  const me = await requireMember("/schedule");
  const db = getDb();
  const [dept, shifts] = await Promise.all([getDepartment(db), listUpcomingShifts(db, 7)]);

  const byDay = new Map<string, ShiftView[]>();
  for (const s of shifts) {
    const day = localDateString(s.startsAt, dept.timeZone);
    byDay.set(day, [...(byDay.get(day) ?? []), s]);
  }

  const dayLabel = (day: string) =>
    new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }).format(
      new Date(`${day}T12:00:00Z`),
    );
  const time = (d: Date) =>
    new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: dept.timeZone }).format(d);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Schedule</h1>
        <p className="mt-1 text-sm text-muted">Next 7 days · times in {dept.timeZone}</p>
      </div>

      {shifts.length === 0 && (
        <p className="card text-sm text-subtle">
          No shifts yet. Add apparatus on the Apparatus page and shifts are created automatically.
        </p>
      )}

      {[...byDay.entries()].map(([day, dayShifts]) => (
        <section key={day} className="space-y-3">
          <h2 className="flex items-center gap-2 font-heading text-lg font-medium">
            {dayLabel(day)}
            <span className="pill pill-dark">{dayShifts[0].platoon} shift</span>
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {dayShifts.map((s) => {
              const staffed = s.crew.length;
              const short = staffed < s.apparatus.minStaffing;
              const full = staffed >= s.apparatus.maxStaffing;
              const mine = s.crew.find((c) => c.memberId === me.id);
              return (
                <article key={s.id} className={`card border-l-4 p-5 ${short ? "border-l-brand" : "border-l-status-green"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold">{s.apparatus.name}</h3>
                      <p className="text-xs text-muted">
                        {time(s.startsAt)} · {Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / 3_600_000)} hours
                      </p>
                    </div>
                    <span
                      className={`pill ${short ? "pill-short" : "pill-staffed"}`}
                      title={`Minimum ${s.apparatus.minStaffing}, seats ${s.apparatus.maxStaffing}`}
                    >
                      {staffed}/{s.apparatus.minStaffing} min{short ? " · short" : ""}
                    </span>
                  </div>
                  <ul className="mt-3 space-y-1.5 text-sm">
                    {s.crew.map((c) => (
                      <li key={c.signupId} className={c.memberId === me.id ? "font-bold" : ""}>
                        {c.name}
                      </li>
                    ))}
                    {Array.from({ length: Math.max(0, s.apparatus.maxStaffing - staffed) }).map((_, i) => (
                      <li key={`open-${i}`} className="text-muted">
                        Open seat{staffed + i < s.apparatus.minStaffing ? " (required)" : ""}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4">
                    {mine ? (
                      <ActionForm
                        action={cancelShiftSignup}
                        submitLabel="Cancel my signup"
                        pendingLabel="Cancelling…"
                        buttonClassName="btn-secondary"
                        className="space-y-2"
                        showSuccess={false}
                      >
                        <input type="hidden" name="signupId" value={mine.signupId} />
                      </ActionForm>
                    ) : full ? (
                      <p className="text-xs text-muted">Full</p>
                    ) : (
                      <ActionForm
                        action={signUpForShift}
                        submitLabel="Sign up"
                        pendingLabel="Signing up…"
                        className="space-y-2"
                        showSuccess={false}
                      >
                        <input type="hidden" name="shiftId" value={s.id} />
                      </ActionForm>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
