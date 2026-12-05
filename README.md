# SmartSchedule

Mobile-friendly shift scheduling for fire departments: platoon rotations,
apparatus with minimum staffing, member signups, and email/SMS notifications
for signups, cancellations, understaffing and shift reminders.

Built with Next.js 16 (App Router), TypeScript, Tailwind, Postgres + Drizzle ORM,
[Resend](https://resend.com) for email and [Twilio](https://twilio.com) for SMS.

## What's here

- **Rotations**: 24/48, 48/96, 9-day Kelly and 24/72, computed in the
  department's own time zone (DST-safe). See `src/lib/rotations.ts`.
- **Apparatus** with minimum staffing and seat counts. Shifts are generated
  four weeks ahead, one 24-hour shift per apparatus per day.
- **Signups**: members sign up for open seats and cancel their own. Seats are
  locked per shift so two people can't take the last one.
- **Notifications** (`src/lib/notifications/`):
  - signup confirmed and signup cancelled, to the member
  - below-minimum alert to officers/admins when a cancellation drops an
    apparatus under minimum staffing
  - shift reminder, sent by an hourly job `reminderHoursBefore` hours ahead
  - each member picks email and/or SMS; every attempt is logged in the
    `notifications` table with a unique key, so nothing is sent twice and
    failed sends are retried up to 3 times by later runs.

> **Sign-in is not built yet.** The header has a temporary "Acting as" picker
> so you can try the app as different members. Don't deploy publicly until
> real authentication replaces it (`src/lib/current-member.ts`).

## Run it locally

```bash
cp .env.example .env.local      # then fill in DATABASE_URL at minimum
npm install
npm run db:migrate              # create tables
npm run db:seed                 # demo department, apparatus, members, shifts
npm run dev
```

Open http://localhost:3000, pick **Admin User** in the header, and add your
own members and apparatus.

Without Resend or Twilio keys the app still works; notifications are recorded
as `skipped` in the `notifications` table.

## Email (Resend)

1. In Resend, add and verify your sending domain (DNS records).
2. Create an API key with sending access.
3. Set `RESEND_API_KEY` and `EMAIL_FROM` (an address on the verified domain,
   e.g. `SmartSchedule <alerts@yourdept.org>`). `EMAIL_REPLY_TO` is optional.

## SMS (Twilio)

US carriers require **A2P 10DLC registration** before application texts are
delivered. This has to be done by the account owner in the Twilio Console:

1. Buy a local number.
2. Register your brand and an A2P campaign (use case: account notifications;
   explain that members opt in on their profile to shift alerts).
3. Create a Messaging Service and add the number to its sender pool.
4. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and
   `TWILIO_MESSAGING_SERVICE_SID` (or `TWILIO_FROM_NUMBER`).
5. Once the campaign is approved, set `SMS_ENABLED=true`.

Texts only go to members with a valid E.164 phone number who have SMS turned
on. Twilio handles STOP/HELP replies automatically for Messaging Services.

## Reminder job

`GET /api/cron/reminders` sends due reminders and keeps shifts generated ahead.
It requires `Authorization: Bearer $CRON_SECRET`. `vercel.json` schedules it
hourly on Vercel (hourly crons need a Pro plan; Hobby runs once a day).
Anywhere else, call it from any scheduler:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://your-app/api/cron/reminders
```

## Tests

```bash
npm test                                   # unit tests
TEST_DATABASE_URL=postgres://... npm test  # plus database tests (wipes that DB)
npm run typecheck && npm run lint
```
