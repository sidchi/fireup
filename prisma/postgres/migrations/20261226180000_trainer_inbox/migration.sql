-- AlterTable
ALTER TABLE "ClientProfile" ADD COLUMN "notifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "TrainerProfile" ADD COLUMN "replyEmails" BOOLEAN NOT NULL DEFAULT true;
