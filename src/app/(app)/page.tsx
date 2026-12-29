import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { getDb } from "@/db";
import { apparatus } from "@/db/schema";
import { requireMember } from "@/lib/auth/session";
import { getDepartment, listUpcomingShifts, type ShiftView } from "@/lib/scheduling";
import { leftOutNote, summarizeDashboard } from "@/lib/dashboard";
import { localDateString } from "@/lib/time";
import { CalendarCheckIcon, TruckIcon } from "@/components/icons";

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading dashboard…</p>}>
      <Dashboard />
    </Suspense>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Mirrors the SmartHub dashboard, with a Today's schedule box on top. */
async function Dashboard() {
  await connection(); // per-request: reads the database and the clock
  const me = await requireMember("/");
  const db = getDb();
  const now = new Date();
  const [dept, shifts, rigs] = await Promise.all([
    getDepartment(db),
    listUpcomingShifts(db, 7, now),
    db
      .select({ name: apparatus.name, inService: apparatus.inService, scheduled: apparatus.scheduled })
      .from(apparatus)
      .orderBy(asc(apparatus.name)),
  ]);
  const sum = summarizeDashboard(shifts, rigs, me.id, now);
  const first = sum.today[0];
  const tz = dept.timeZone;
  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...o, timeZone: tz }).format(d);
  const hours = (s: ShiftView) => Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / 3_600_000);
  const note = leftOutNote(sum.outOfServiceNames, sum.hiddenNames);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-line pb-3">
        <p className="font-heading text-xl">{localDateString(now, tz)}</p>
        <p className="text-right font-heading text-xl">
          {dept.name}
          {first && ` · ${first.platoon} Shift`}
        </p>
      </div>

      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="section-title">Today&apos;s schedule</h1>
            {first && (
              <p className="text-xs text-muted">
                {first.platoon} shift · {fmt(first.startsAt, { weekday: "long", month: "short", day: "numeric" })} ·{" "}
                {fmt(first.startsAt, { hour: "numeric", minute: "2-digit" })}, {hours(first)} hours
              </p>
            )}
          </div>
          <Link href="/schedule" className="btn-outline">
            Open SmartSchedule
          </Link>
        </div>

        {sum.today.length === 0 ? (
          <p className="text-sm text-subtle">No shifts today. Add apparatus on the Apparatus page.</p>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3 xl:gap-0 xl:divide-x xl:divide-line">
            {sum.today.map((s) => (
              <ApparatusBox key={s.id} shift={s} showId={dept.showMemberIds} />
            ))}
          </div>
        )}
        {note && <p className="text-xs text-muted">{note}</p>}
      </section>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon={<TruckIcon size={36} />} value={sum.inService} label="In Service" />
        <Tile icon={<TruckIcon size={36} />} value={sum.outOfService} label="Out of Service" />
        <Tile icon={<CalendarCheckIcon size={36} />} value={sum.openSeatsToday} label="Open Seats Today" />
        <Tile icon={<CalendarCheckIcon size={36} />} value={sum.myShifts} label="My Shifts This Week" />
      </div>

      <section className="card space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title">Open seats, next 7 days</h2>
          <p className="text-xs text-muted">Seats still needed to meet minimum staffing</p>
        </div>
        {sum.shortAhead.length === 0 ? (
          <p className="py-3 text-sm text-subtle">Every shift in the next 7 days meets minimum staffing.</p>
        ) : (
          <ul className="divide-y divide-line-strong">
            {sum.shortAhead.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm">
                <span className="w-full text-muted sm:w-[200px]">
                  {fmt(s.startsAt, { weekday: "short", month: "short", day: "numeric" })} · {s.platoon} shift
                </span>
                <span className="w-[140px] font-bold">{s.apparatus.name}</span>
                <span className="pill pill-short">
                  {s.staffing.openRequired} required
                  {s.staffing.openOptional > 0 && ` · ${s.staffing.openOptional} optional`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ApparatusBox({ shift, showId }: { shift: ShiftView; showId: boolean }) {
  const { staffing } = shift;
  return (
    <div className="xl:px-5 xl:first:pl-0 xl:last:pr-0">
      <div className="flex items-center justify-between pb-2">
        <h3 className="text-base font-bold">{shift.apparatus.name}</h3>
        <span className={`pill ${staffing.short ? "pill-short" : "pill-staffed"}`}>
          {staffing.requiredFilled}/{staffing.requiredTotal} min{staffing.short ? " · short" : ""}
        </span>
      </div>
      <div className="flex gap-2.5 border-b border-line py-1 text-xs font-semibold text-muted">
        <span className="w-20 shrink-0">Rank</span>
        <span>Name and ID</span>
      </div>
      <ul>
        {shift.seats.map((seat) => {
          const holders = shift.crew.filter((c) => c.seatId === seat.id);
          if (holders.length === 0) {
            return (
              <li key={seat.id} className="flex items-center gap-2.5 border-b border-line py-2 text-sm">
                <span className="w-20 shrink-0">
                  <span className="pill pill-short">Open seat</span>
                </span>
                <span className="text-muted">{seat.required ? "Required" : "Optional"}</span>
              </li>
            );
          }
          return holders.map((c) => (
            <li key={c.signupId} className="flex items-center gap-2.5 border-b border-line py-2 text-sm">
              <span className="w-20 shrink-0">
                <span className="pill pill-neutral">{c.rank || seat.label.split(" ")[0]}</span>
              </span>
              <span className="text-muted">{c.name}</span>
              {showId && c.memberNumber && <span className="text-xs text-muted">ID {c.memberNumber}</span>}
            </li>
          ));
        })}
      </ul>
    </div>
  );
}

/** SmartHub dashboard tile: red-to-orange gradient, white icon, number and label. */
function Tile({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) {
  return (
    <div className="flex h-[110px] items-center gap-6 rounded-lg bg-gradient-to-r from-[#f04127] to-[#f8814b] px-7 text-white shadow-card">
      {icon}
      <div>
        <p className="font-heading text-xl leading-7">{pad(value)}</p>
        <p className="text-xs">{label}</p>
      </div>
    </div>
  );
}
