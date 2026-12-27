ALTER TABLE "Channel" ADD COLUMN "lastInboundAt" TIMESTAMP(3);
ALTER TABLE "Message" ADD COLUMN "templateName" TEXT;
ALTER TABLE "Message" ADD COLUMN "templateParams" TEXT;
ALTER TABLE "Message" ADD COLUMN "mediaAttachmentId" TEXT;
