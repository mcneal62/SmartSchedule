import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { requireMember } from "@/lib/auth/session";
import { canSignUp } from "@/lib/auth/permissions";
import { checkQualified, coverage, isVolunteer, type QualifiedMember } from "@/lib/positions";
import { getDepartment, listUpcomingShifts, qualificationsOf, type ShiftView } from "@/lib/scheduling";
import { localDateString } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { MemberName } from "@/components/member-name";
import { SignUpDialog, type PositionOption, type TimeOption } from "@/components/sign-up-dialog";
import { cancelShiftSignup, signUpForShift } from "@/app/actions";

export default function SchedulePage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading schedule…</p>}>
      <Schedule />
    </Suspense>
  );
}

const HOUR = 3_600_000;

async function Schedule() {
  await connection(); // per-request: reads the database and the clock
  const me = await requireMember("/schedule");
  const db = getDb();
  const [dept, shifts, quals] = await Promise.all([
    getDepartment(db),
    listUpcomingShifts(db, 7),
    qualificationsOf(db, me.id),
  ]);
  const showId = dept.showMemberIds;
  const volunteer = isVolunteer(me.platoon);
  const signUpAllowed = canSignUp(me);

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
  const shortTime = (d: Date) =>
    new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: dept.timeZone })
      .format(d)
      .replace(":00", "");
  const timeWithDay = (d: Date) => {
    const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: dept.timeZone }).format(d);
    return `${time(d)} ${weekday}`;
  };
  const hours = (s: ShiftView) => Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / HOUR);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Schedule</h1>
        <p className="mt-1 text-sm text-muted">Next 7 days · times in {dept.timeZone}</p>
      </div>

      {!signUpAllowed && (
        <p className="card text-sm text-subtle">
          Your scheduling access is off, so you can view the schedule but not sign up. An officer or admin can turn it on.
        </p>
      )}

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
              const { staffing } = s;
              const mine = s.crew.find((c) => c.memberId === me.id);
              const options = positionOptions(s, quals, volunteer);
              const canPick = options.some((o) => o.state === "available");
              const seatIds = new Set(s.seats.map((seat) => seat.id));
              const unseated = s.crew.filter((c) => c.seatId === null || !seatIds.has(c.seatId));
              return (
                <article
                  key={s.id}
                  className={`card border-l-4 p-5 ${staffing.short ? "border-l-brand" : "border-l-status-green"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold">{s.apparatus.name}</h3>
                      <p className="text-xs text-muted">
                        {time(s.startsAt)} · {hours(s)} hours
                      </p>
                    </div>
                    {s.apparatus.inService ? (
                      <span
                        className={`pill ${staffing.short ? "pill-short" : "pill-staffed"}`}
                        title={`${staffing.requiredTotal} required positions, ${staffing.total} in all`}
                      >
                        {staffing.requiredFilled}/{staffing.requiredTotal} min{staffing.short ? " · short" : ""}
                      </span>
                    ) : (
                      <span className="pill pill-neutral">Out of service</span>
                    )}
                  </div>
                  <ul className="mt-3 space-y-1.5 text-sm">
                    {s.seats.map((seat) => {
                      const holders = s.crew.filter((c) => c.seatId === seat.id);
                      if (holders.length === 0) {
                        return (
                          <li key={seat.id} className="text-muted">
                            {seat.label} · open{seat.required ? " (required)" : ""}
                          </li>
                        );
                      }
                      return holders.map((c) => (
                        <li key={c.signupId} className={c.memberId === me.id ? "font-bold" : ""}>
                          <MemberName name={c.name} memberNumber={c.memberNumber} showId={showId} />
                          {c.startsAt && c.endsAt && (
                            <span className="ml-1 text-xs font-normal text-subtle">
                              ({shortTime(c.startsAt)} to {shortTime(c.endsAt)})
                            </span>
                          )}
                        </li>
                      ));
                    })}
                    {unseated.map((c) => (
                      <li key={c.signupId} className={c.memberId === me.id ? "font-bold" : ""}>
                        <MemberName name={c.name} memberNumber={c.memberNumber} showId={showId} />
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
                    ) : !signUpAllowed || !s.apparatus.inService ? null : canPick ? (
                      <SignUpDialog
                        action={signUpForShift}
                        shiftId={s.id}
                        title={`Sign up for ${s.apparatus.name}`}
                        subtitle={`${dayLabel(day)} · ${s.platoon} shift · ${time(s.startsAt)}, ${hours(s)} hours`}
                        options={options}
                        volunteer={volunteer}
                        startOptions={timeOptions(s, "start", timeWithDay)}
                        endOptions={timeOptions(s, "end", timeWithDay)}
                        shiftNote={`Volunteers can sign up for any part of the shift, which runs ${timeWithDay(s.startsAt)} to ${timeWithDay(s.endsAt)}.`}
                      />
                    ) : staffing.filled === staffing.total && !volunteer ? (
                      <p className="text-xs text-muted">Full</p>
                    ) : (
                      <p className="text-xs text-muted">No open seats you&apos;re qualified for</p>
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

/** Every position on the shift, marked as one the member can pick, one that's taken, or one they aren't qualified for. */
function positionOptions(s: ShiftView, quals: QualifiedMember, volunteer: boolean): PositionOption[] {
  const shiftLength = s.endsAt.getTime() - s.startsAt.getTime();
  return s.seats.map((seat) => {
    const holders = s.crew.filter((c) => c.seatId === seat.id);
    const covered = holders.reduce((ms, h) => {
      const c = coverage(h, s);
      return ms + (c.endsAt.getTime() - c.startsAt.getTime());
    }, 0);
    // Members need the whole shift free; volunteers can take whatever part is left.
    const open = volunteer ? covered < shiftLength : holders.length === 0;
    const check = checkQualified(quals, seat, s.apparatus);
    const need = seat.required ? "required" : "optional";
    const base = { seatId: seat.id, label: seat.label, required: seat.required };
    if (!check.ok) return { ...base, state: "unqualified", detail: check.reason };
    if (!open) return { ...base, state: "filled", detail: `Filled · ${need}` };
    return { ...base, state: "available", detail: holders.length ? `Open for part of the shift · ${need}` : `Open · ${need}` };
  });
}

/** Hourly start or end times across the shift, for volunteers. */
function timeOptions(s: ShiftView, kind: "start" | "end", label: (d: Date) => string): TimeOption[] {
  const out: TimeOption[] = [];
  const first = s.startsAt.getTime() + (kind === "end" ? HOUR : 0);
  const last = s.endsAt.getTime() - (kind === "start" ? HOUR : 0);
  for (let t = first; t <= last; t += HOUR) {
    const d = new Date(t);
    out.push({ value: d.toISOString(), label: label(d) });
  }
  return out;
}
