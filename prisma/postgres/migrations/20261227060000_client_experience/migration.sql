-- AlterTable
ALTER TABLE "Occurrence" ADD COLUMN     "completedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Reply" ALTER COLUMN "channelId" DROP NOT NULL;

