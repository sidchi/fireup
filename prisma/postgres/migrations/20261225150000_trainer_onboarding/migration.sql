-- AlterTable
ALTER TABLE "TrainerProfile" ADD COLUMN     "brandColor" TEXT NOT NULL DEFAULT '#c2410c',
ADD COLUMN     "tagline" TEXT;

-- CreateTable
CREATE TABLE "BusinessHours" (
    "id" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,

    CONSTRAINT "BusinessHours_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BusinessHours_trainerId_weekday_startMinute_key" ON "BusinessHours"("trainerId", "weekday", "startMinute");

-- AddForeignKey
ALTER TABLE "BusinessHours" ADD CONSTRAINT "BusinessHours_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "TrainerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prisma cannot express checks, so they are written here and in the SQLite migration.
ALTER TABLE "BusinessHours" ADD CONSTRAINT "BusinessHours_weekday_check" CHECK ("weekday" BETWEEN 1 AND 7);
ALTER TABLE "BusinessHours" ADD CONSTRAINT "BusinessHours_interval_check" CHECK ("startMinute" >= 0 AND "startMinute" < "endMinute" AND "endMinute" <= 1440);
