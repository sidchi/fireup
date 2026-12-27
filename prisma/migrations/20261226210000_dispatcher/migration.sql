-- CreateTable
CREATE TABLE "Dispatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "occurrenceId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "units" INTEGER NOT NULL,
    "queuedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Dispatch_occurrenceId_fkey" FOREIGN KEY ("occurrenceId") REFERENCES "Occurrence" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Dispatch_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "TrainerProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MessageUsage" (
    "trainerId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY ("trainerId", "period"),
    CONSTRAINT "MessageUsage_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "TrainerProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- AlterTable
-- By hand: adding the column in place, rather than the table rebuild Prisma generates.
ALTER TABLE "TrainerProfile" ADD COLUMN "monthlyMessageQuota" INTEGER NOT NULL DEFAULT 500;

-- CreateIndex
CREATE INDEX "Dispatch_trainerId_idx" ON "Dispatch"("trainerId");

-- CreateIndex
CREATE UNIQUE INDEX "Dispatch_occurrenceId_channel_key" ON "Dispatch"("occurrenceId", "channel");

