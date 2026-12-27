-- Queue state for outbound messages.

ALTER TYPE "MessageStatus" ADD VALUE 'SENDING' AFTER 'QUEUED';
ALTER TYPE "MessageStatus" ADD VALUE 'DEAD';
ALTER TYPE "MessageStatus" ADD VALUE 'BLOCKED';

ALTER TABLE "Message" ADD COLUMN "subject" TEXT,
ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "nextAttemptAt" TIMESTAMP(3),
ADD COLUMN "expiresAt" TIMESTAMP(3),
ADD COLUMN "lockToken" TEXT,
ADD COLUMN "lockedUntil" TIMESTAMP(3),
ADD COLUMN "lastError" TEXT;

CREATE INDEX "Message_status_nextAttemptAt_idx" ON "Message"("status", "nextAttemptAt");
