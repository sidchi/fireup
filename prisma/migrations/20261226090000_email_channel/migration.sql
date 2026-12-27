-- Plain ADD COLUMN: rebuilding these tables would disturb the rows that reference them.
ALTER TABLE "Channel" ADD COLUMN "bouncedAt" DATETIME;
ALTER TABLE "Message" ADD COLUMN "html" TEXT;
