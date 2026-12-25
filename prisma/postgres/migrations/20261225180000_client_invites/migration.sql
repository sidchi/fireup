-- AlterTable
ALTER TABLE "Invite" ADD COLUMN     "claimId" TEXT,
ADD COLUMN     "claimName" TEXT,
ADD COLUMN     "claimTimeZone" TEXT,
ADD COLUMN     "name" TEXT;

-- CreateTable
CREATE TABLE "InviteVerification" (
    "id" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "type" "ChannelType" NOT NULL,
    "address" TEXT NOT NULL,
    "consented" BOOLEAN NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "verifiedAt" TIMESTAMP(3),

    CONSTRAINT "InviteVerification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InviteVerification_inviteId_type_key" ON "InviteVerification"("inviteId", "type");

-- AddForeignKey
ALTER TABLE "InviteVerification" ADD CONSTRAINT "InviteVerification_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "Invite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

