-- AlterTable
ALTER TABLE "TrainerProfile" ADD COLUMN     "monthlyMessageQuota" INTEGER NOT NULL DEFAULT 500;

-- CreateTable
CREATE TABLE "Dispatch" (
    "id" TEXT NOT NULL,
    "occurrenceId" TEXT NOT NULL,
    "channel" "ChannelType" NOT NULL,
    "trainerId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "units" INTEGER NOT NULL,
    "queuedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Dispatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageUsage" (
    "trainerId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MessageUsage_pkey" PRIMARY KEY ("trainerId","period")
);

-- CreateIndex
CREATE INDEX "Dispatch_trainerId_idx" ON "Dispatch"("trainerId");

-- CreateIndex
CREATE UNIQUE INDEX "Dispatch_occurrenceId_channel_key" ON "Dispatch"("occurrenceId", "channel");

-- AddForeignKey
ALTER TABLE "Dispatch" ADD CONSTRAINT "Dispatch_occurrenceId_fkey" FOREIGN KEY ("occurrenceId") REFERENCES "Occurrence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispatch" ADD CONSTRAINT "Dispatch_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "TrainerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageUsage" ADD CONSTRAINT "MessageUsage_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "TrainerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

