-- Plain ADD COLUMN: rebuilding these tables would disturb the rows that reference them.
ALTER TABLE "Channel" ADD COLUMN "lastInboundAt" DATETIME;
ALTER TABLE "Message" ADD COLUMN "templateName" TEXT;
ALTER TABLE "Message" ADD COLUMN "templateParams" TEXT;
ALTER TABLE "Message" ADD COLUMN "mediaAttachmentId" TEXT;
