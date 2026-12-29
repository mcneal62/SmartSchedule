# SmartSchedule

Mobile-friendly shift scheduling for fire departments: platoon rotations,
apparatus with minimum staffing, member signups, and email/SMS notifications
for signups, cancellations, understaffing and shift reminders.

Built with Next.js 16 (App Router), TypeScript, Tailwind, Postgres + Drizzle ORM,
[Resend](https://resend.com) for email and [Twilio](https://twilio.com) for SMS.

## What's here

- **Rotations**: 24/48, 48/96, 9-day Kelly and 24/72, computed in the
  department's own time zone (DST-safe). See `src/lib/rotations.ts`.
- **Apparatus with riding positions** (`src/lib/positions.ts`): fire
  apparatus have an officer, a driver and rear (firefighter) seats; ambulances
  have a driver, an aide and a third. Required seats set minimum staffing.
  Apparatus can be hidden from SmartSchedule (Show/Hide); hidden or
  out-of-service apparatus get no new shifts. Shifts are generated four weeks
  ahead, one 24-hour shift per apparatus per day.
- **Signups by position**: Sign up opens a pop-up to pick a position. A member
  can take a seat only if the apparatus is checked under their Apparatus
  Qualifications and the position under their SmartSchedule Positions.
  Volunteers (platoon V) can sign up for part of a shift, and a part-shift
  volunteer counts toward minimum staffing. Shift rows are locked so two
  people can't take the same seat.
- **Scheduling access**, separate from the member role: Disabled (view the
  schedule only), Enabled (sign up), Admin (Scheduling Administration: manages
  the schedule and apparatus, not members). Members have an ID number (up to
  8 digits) shown next to their name, and a short rank.
- **Notifications** (`src/lib/notifications/`):
  - signup confirmed and signup cancelled, to the member
  - below-minimum alert to officers/admins when a cancellation drops an
    apparatus under minimum staffing
  - shift reminder, sent by an hourly job `reminderHoursBefore` hours ahead
  - each member picks email and/or SMS; every attempt is logged in the
    `notifications` table with a unique key, so nothing is sent twice and
    failed sends are retried up to 3 times by later runs.

- **Sign-in** (`src/lib/auth/`): members sign in with the email address the
  department has on file. They get an email with a one-tap link and a 6-digit
  code (the code helps when the link opens in a different browser, like a
  phone's mail app). No passwords to manage. See [Sign-in](#sign-in).

- **APS SmartHub look**: the app uses the SmartHub portal's colors, fonts,
  white top bar and left icon menu, from the Figma file "SmartSchedule App
  Design". See [Look and menu](#look-and-menu).

## Run it locally

```bash
cp .env.example .env.local      # fill in DATABASE_URL and SEED_ADMIN_EMAIL
npm install
npm run db:migrate              # create tables
npm run db:seed                 # demo department, apparatus, members, shifts
npm run dev
```

Open http://localhost:3000 and sign in with your `SEED_ADMIN_EMAIL`. Without
Resend set up, the sign-in link and code print in the terminal running
`npm run dev`. Then add your own members (with their emails) and apparatus.

Without Resend or Twilio keys the app still works; notifications are recorded
as `skipped` in the `notifications` table.

## Sign-in

- **How it works:** enter your email, then tap the link or type the code from
  the email. Links and codes work once, for 15 minutes. You stay signed in on
  that device for 30 days, or until you tap **Sign out**.
- **Who can sign in:** only active members with an email on the Members page.
  Admins and officers add members; only admins can give the officer or admin
  role. Members sign up for shifts and cancel their own signups.
- **Your first admin:** set `SEED_ADMIN_EMAIL` (and optionally
  `SEED_ADMIN_NAME`) and run `npm run db:seed`. It makes that email an admin,
  adding the member if needed, on a new or existing database.
- **Protections:** only hashes of links, codes and sessions are stored; at most
  5 sign-in emails per member per 15 minutes; a code stops working after 5 wrong
  tries and code entry locks for an hour after 10; the form answers the same way
  whether or not an email belongs to a member; the emailed link opens a page
  with a button, so email scanners that open links can't use it up; sign-in
  links are built only from `APP_URL`; deactivated members are signed out at
  once.
- **In production you need:** `APP_URL` (your public address, `https://...`),
  `RESEND_API_KEY` and `EMAIL_FROM` on a verified domain (see below). The
  session cookie is marked secure, so the site must be served over HTTPS.

### Department portal sign-in (later)

The plan is for members to sign in with their APS SmartHub portal account.
Sessions, roles and sign-out don't care how someone proved who they are, so a
portal sign-in only has to verify the portal's response and call
`memberForExternalIdentity()` (`src/lib/auth/external.ts`), then
`startSession()`. It links the portal account to the member with the same
verified email the first time, and remembers the link in `member_identities`.
It never creates members, so the roster stays under admin control. Email
sign-in can stay on as a fallback.

To connect it we need from the portal side: the protocol (OpenID Connect or
SAML), the client ID and secret or SAML metadata, the redirect URL to register,
which claim holds a stable user id and whether email is verified, and how a
user's department is identified, if SmartSchedule will serve more than one
department.

## Look and menu

Colors and type live in `src/app/globals.css` (SmartHub red `#EF4127`,
red-to-orange tiles, Nunito and Montserrat). The logo in
`src/components/logo.tsx` is a stand-in until APS provides the real file.

The left menu depends on the kind of department, set per deployment:

- `SMARTHUB_CLIENT=scheduling` (default): only the SmartSchedule screens.
- `SMARTHUB_CLIENT=smarthub`: every SmartHub item plus SmartSchedule.
  SmartHub-only items (Incidents, Subscriptions and so on) open
  `SMARTHUB_PORTAL_URL`; without it they show greyed out.

On a phone the same menu slides out from the button at the top left.

Screens (all from the Figma file):

- **Dashboard** (`/`): Today's schedule box (rank, name and ID for each seat
  on each in-service apparatus), summary tiles, and shifts in the next 7 days
  still short of minimum staffing.
- **SmartSchedule** (`/schedule`): the week, with the sign-up pop-up.
- **Members** (`/members`): SmartHub's Station Member Management list, with
  Status and Scheduling columns that change on click. Add Member and Edit
  Member Details hold General Information, Apparatus Qualifications,
  SmartSchedule Positions and Access Level.
- **Apparatus** (`/apparatus`): SmartHub's Apparatus Status Management list
  with Status and SmartSchedule Show/Hide toggles. Edit Apparatus has the
  riding positions.
- **SmartSchedule Admin** (`/admin`): Show member ID numbers on or off.
- **Shift Setup** (`/shift-setup`): rotation, start time, time zone and
  reminder timing. Changing the timing rebuilds future shifts nobody has
  signed up for.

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
