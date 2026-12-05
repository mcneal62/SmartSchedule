import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { currentMember } from "@/lib/current-member";
import { getDepartment, listUpcomingShifts, type ShiftView } from "@/lib/scheduling";
import { localDateString } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { cancelShiftSignup, signUpForShift } from "./actions";

export default function SchedulePage() {
  return (
    <Suspense fallback={<p className="text-stone-500">Loading schedule…</p>}>
      <Schedule />
    </Suspense>
  );
}

async function Schedule() {
  await connection(); // per-request: reads the database and the clock
  const db = getDb();
  const [dept, me, shifts] = await Promise.all([getDepartment(db), currentMember(), listUpcomingShifts(db, 7)]);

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
        <h1 className="text-2xl font-bold">{dept.name}</h1>
        <p className="text-sm text-stone-500">Next 7 days · times in {dept.timeZone}</p>
      </div>

      {!me && (
        <p className="card text-sm text-stone-600">Pick who you are in the header to sign up for shifts.</p>
      )}

      {shifts.length === 0 && (
        <p className="card text-sm text-stone-600">
          No shifts yet. Add apparatus on the Apparatus page and shifts are created automatically.
        </p>
      )}

      {[...byDay.entries()].map(([day, dayShifts]) => (
        <section key={day} className="space-y-3">
          <h2 className="flex items-baseline gap-2 text-lg font-semibold">
            {dayLabel(day)}
            <span className="rounded-full bg-stone-900 px-2 py-0.5 text-xs font-bold text-white">
              {dayShifts[0].platoon} shift
            </span>
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {dayShifts.map((s) => {
              const staffed = s.crew.length;
              const short = staffed < s.apparatus.minStaffing;
              const full = staffed >= s.apparatus.maxStaffing;
              const mine = me ? s.crew.find((c) => c.memberId === me.id) : undefined;
              return (
                <article key={s.id} className={`card border-l-4 ${short ? "border-l-brand" : "border-l-green-600"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">{s.apparatus.name}</h3>
                      <p className="text-xs text-stone-500">
                        {time(s.startsAt)} · {Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / 3_600_000)} hours
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        short ? "bg-red-100 text-red-800" : "bg-green-100 text-green-800"
                      }`}
                      title={`Minimum ${s.apparatus.minStaffing}, seats ${s.apparatus.maxStaffing}`}
                    >
                      {staffed}/{s.apparatus.minStaffing} min{short ? " · short" : ""}
                    </span>
                  </div>
                  <ul className="mt-3 space-y-1 text-sm">
                    {s.crew.map((c) => (
                      <li key={c.signupId} className={c.memberId === me?.id ? "font-semibold" : ""}>
                        {c.name}
                      </li>
                    ))}
                    {Array.from({ length: Math.max(0, s.apparatus.maxStaffing - staffed) }).map((_, i) => (
                      <li key={`open-${i}`} className="text-stone-400">
                        Open seat{staffed + i < s.apparatus.minStaffing ? " (required)" : ""}
                      </li>
                    ))}
                  </ul>
                  {me && (
                    <div className="mt-3">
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
                        <p className="text-xs text-stone-500">Full</p>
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
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
