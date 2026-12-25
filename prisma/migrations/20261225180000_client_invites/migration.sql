-- AlterTable
ALTER TABLE "Invite" ADD COLUMN "claimId" TEXT;
ALTER TABLE "Invite" ADD COLUMN "claimName" TEXT;
ALTER TABLE "Invite" ADD COLUMN "claimTimeZone" TEXT;
ALTER TABLE "Invite" ADD COLUMN "name" TEXT;

-- CreateTable
CREATE TABLE "InviteVerification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "inviteId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "consented" BOOLEAN NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "verifiedAt" DATETIME,
    CONSTRAINT "InviteVerification_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "Invite" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "InviteVerification_inviteId_type_key" ON "InviteVerification"("inviteId", "type");

