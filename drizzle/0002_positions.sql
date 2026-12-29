CREATE TYPE "public"."apparatus_category" AS ENUM('fire', 'ambulance');--> statement-breakpoint
CREATE TYPE "public"."scheduling_access" AS ENUM('disabled', 'enabled', 'admin');--> statement-breakpoint
CREATE TABLE "apparatus_seats" (
	"id" serial PRIMARY KEY NOT NULL,
	"apparatus_id" integer NOT NULL,
	"position" text NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member_apparatus" (
	"member_id" integer NOT NULL,
	"apparatus_id" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "apparatus" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "apparatus" ADD COLUMN "category" "apparatus_category" DEFAULT 'fire' NOT NULL;--> statement-breakpoint
ALTER TABLE "apparatus" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "apparatus" ADD COLUMN "oos_notes" text;--> statement-breakpoint
ALTER TABLE "apparatus" ADD COLUMN "scheduled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "department" ADD COLUMN "show_member_ids" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "member_number" text;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "rank" text;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "scheduling_access" "scheduling_access" DEFAULT 'enabled' NOT NULL;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "positions" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "signups" ADD COLUMN "seat_id" integer;--> statement-breakpoint
ALTER TABLE "signups" ADD COLUMN "starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "signups" ADD COLUMN "ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "apparatus_seats" ADD CONSTRAINT "apparatus_seats_apparatus_id_apparatus_id_fk" FOREIGN KEY ("apparatus_id") REFERENCES "public"."apparatus"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_apparatus" ADD CONSTRAINT "member_apparatus_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_apparatus" ADD CONSTRAINT "member_apparatus_apparatus_id_apparatus_id_fk" FOREIGN KEY ("apparatus_id") REFERENCES "public"."apparatus"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "apparatus_seats_apparatus_idx" ON "apparatus_seats" USING btree ("apparatus_id","sort");--> statement-breakpoint
CREATE UNIQUE INDEX "member_apparatus_unique" ON "member_apparatus" USING btree ("member_id","apparatus_id");--> statement-breakpoint
ALTER TABLE "signups" ADD CONSTRAINT "signups_seat_id_apparatus_seats_id_fk" FOREIGN KEY ("seat_id") REFERENCES "public"."apparatus_seats"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "members_number_unique" ON "members" USING btree ("member_number");--> statement-breakpoint
-- Backfill: ambulances (kind "medic" or "ambulance") get driver, aide and third seats.
UPDATE "apparatus" SET "category" = 'ambulance' WHERE lower("kind") IN ('medic', 'ambulance');--> statement-breakpoint
-- Backfill: turn each apparatus's seat count into riding positions; the first
-- "minimum staffing" seats are required.
INSERT INTO "apparatus_seats" ("apparatus_id", "position", "required", "sort")
SELECT a."id",
  CASE
    WHEN a."category" = 'ambulance' THEN (CASE g.i WHEN 1 THEN 'ems_driver' WHEN 2 THEN 'aide' ELSE 'third' END)
    ELSE (CASE g.i WHEN 1 THEN 'officer' WHEN 2 THEN 'driver' ELSE 'firefighter' END)
  END,
  g.i <= a."min_staffing",
  g.i
FROM "apparatus" a
CROSS JOIN LATERAL generate_series(1, CASE WHEN a."category" = 'ambulance' THEN LEAST(a."max_staffing", 3) ELSE a."max_staffing" END) AS g(i);--> statement-breakpoint
-- Backfill: put existing active signups in seats, in the order members signed up.
UPDATE "signups" s SET "seat_id" = x."seat_id"
FROM (
  SELECT su."id" AS signup_id, seat."id" AS seat_id
  FROM (
    SELECT su."id", sh."apparatus_id", row_number() OVER (PARTITION BY su."shift_id" ORDER BY su."created_at", su."id") AS rn
    FROM "signups" su JOIN "shifts" sh ON sh."id" = su."shift_id"
    WHERE su."cancelled_at" IS NULL
  ) su
  JOIN "apparatus_seats" seat ON seat."apparatus_id" = su."apparatus_id" AND seat."sort" = su.rn
) x
WHERE s."id" = x.signup_id;--> statement-breakpoint
-- Backfill: existing members keep signing up as before, so they get every
-- position and apparatus qualification. Officers and admins can narrow these.
UPDATE "members" SET "positions" = ARRAY['officer','driver_pump','driver_aerial','firefighter','ems_driver','aide','third'];--> statement-breakpoint
INSERT INTO "member_apparatus" ("member_id", "apparatus_id")
SELECT m."id", a."id" FROM "members" m CROSS JOIN "apparatus" a ON CONFLICT DO NOTHING;
