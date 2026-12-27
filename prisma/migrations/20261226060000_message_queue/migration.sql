-- Queue state for outbound messages. Plain ADD COLUMNs: rebuilding "Message" would unlink the
-- replies that point at it. (SQLite stores enums as text, so the new statuses need nothing.)

ALTER TABLE "Message" ADD COLUMN "subject" TEXT;
ALTER TABLE "Message" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Message" ADD COLUMN "nextAttemptAt" DATETIME;
ALTER TABLE "Message" ADD COLUMN "expiresAt" DATETIME;
ALTER TABLE "Message" ADD COLUMN "lockToken" TEXT;
ALTER TABLE "Message" ADD COLUMN "lockedUntil" DATETIME;
ALTER TABLE "Message" ADD COLUMN "lastError" TEXT;

CREATE INDEX "Message_status_nextAttemptAt_idx" ON "Message"("status", "nextAttemptAt");
