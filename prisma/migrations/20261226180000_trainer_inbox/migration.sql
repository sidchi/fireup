-- AlterTable
ALTER TABLE "ClientProfile" ADD COLUMN "notifiedAt" DATETIME;

-- AlterTable
ALTER TABLE "TrainerProfile" ADD COLUMN "replyEmails" BOOLEAN NOT NULL DEFAULT true;
