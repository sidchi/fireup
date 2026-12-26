-- Sessions become content only; their dates move to Occurrence, with the rule in Schedule.

CREATE TYPE "ScheduleFrequency" AS ENUM ('ONCE', 'WEEKLY');
CREATE TYPE "OccurrenceStatus" AS ENUM ('SCHEDULED', 'SKIPPED', 'COMPLETED');

CREATE TABLE "Schedule" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "frequency" "ScheduleFrequency" NOT NULL,
    "timeZone" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "minute" INTEGER NOT NULL,
    "weekdays" INTEGER NOT NULL DEFAULT 0,
    "intervalWeeks" INTEGER NOT NULL DEFAULT 1,
    "untilDate" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Schedule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Schedule_minute_check" CHECK ("minute" BETWEEN 0 AND 1439),
    CONSTRAINT "Schedule_weekdays_check" CHECK ("weekdays" BETWEEN 0 AND 127),
    CONSTRAINT "Schedule_intervalWeeks_check" CHECK ("intervalWeeks" BETWEEN 1 AND 4)
);

CREATE TABLE "Occurrence" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "slotDate" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "status" "OccurrenceStatus" NOT NULL DEFAULT 'SCHEDULED',
    "moved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Occurrence_pkey" PRIMARY KEY ("id")
);

-- Each already-timed session keeps that one date (slot taken from the UTC date).
INSERT INTO "Occurrence" ("id", "sessionId", "slotDate", "startsAt", "status", "createdAt", "updatedAt")
SELECT 'mig_' || "id", "id", to_char("startsAt", 'YYYY-MM-DD'), "startsAt",
       "status"::text::"OccurrenceStatus", "createdAt", "updatedAt"
FROM "Session" WHERE "startsAt" IS NOT NULL;

DROP INDEX "Session_planId_startsAt_idx";
DROP INDEX "Session_status_startsAt_idx";
ALTER TABLE "Session" DROP COLUMN "startsAt", DROP COLUMN "status";
DROP TYPE "SessionStatus";
CREATE INDEX "Session_planId_idx" ON "Session"("planId");

CREATE UNIQUE INDEX "Schedule_sessionId_key" ON "Schedule"("sessionId");
CREATE INDEX "Occurrence_sessionId_startsAt_idx" ON "Occurrence"("sessionId", "startsAt");
CREATE INDEX "Occurrence_status_startsAt_idx" ON "Occurrence"("status", "startsAt");
CREATE UNIQUE INDEX "Occurrence_sessionId_slotDate_key" ON "Occurrence"("sessionId", "slotDate");

ALTER TABLE "Schedule" ADD CONSTRAINT "Schedule_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Occurrence" ADD CONSTRAINT "Occurrence_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
