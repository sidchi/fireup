-- AlterTable
ALTER TABLE "Reply" ADD COLUMN "providerMediaId" TEXT;
ALTER TABLE "Reply" ADD COLUMN "mediaContentType" TEXT;
ALTER TABLE "Reply" ADD COLUMN "mediaFileName" TEXT;
ALTER TABLE "Reply" ADD COLUMN "mediaSizeBytes" INTEGER;
ALTER TABLE "Reply" ADD COLUMN "mediaError" TEXT;
