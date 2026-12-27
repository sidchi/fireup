-- AlterTable
ALTER TABLE "Occurrence" ADD COLUMN "completedAt" DATETIME;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Reply" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientProfileId" TEXT NOT NULL,
    "channelId" TEXT,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT,
    "inReplyToId" TEXT,
    "providerMessageId" TEXT NOT NULL,
    "body" TEXT,
    "mediaKey" TEXT,
    "providerMediaId" TEXT,
    "mediaContentType" TEXT,
    "mediaFileName" TEXT,
    "mediaSizeBytes" INTEGER,
    "mediaError" TEXT,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" DATETIME,
    CONSTRAINT "Reply_clientProfileId_userId_fkey" FOREIGN KEY ("clientProfileId", "userId") REFERENCES "ClientProfile" ("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Reply_channelId_userId_fkey" FOREIGN KEY ("channelId", "userId") REFERENCES "Channel" ("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Reply_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Reply_inReplyToId_fkey" FOREIGN KEY ("inReplyToId") REFERENCES "Message" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Reply" ("body", "channelId", "clientProfileId", "id", "inReplyToId", "mediaContentType", "mediaError", "mediaFileName", "mediaKey", "mediaSizeBytes", "providerMediaId", "providerMessageId", "readAt", "receivedAt", "sessionId", "userId") SELECT "body", "channelId", "clientProfileId", "id", "inReplyToId", "mediaContentType", "mediaError", "mediaFileName", "mediaKey", "mediaSizeBytes", "providerMediaId", "providerMessageId", "readAt", "receivedAt", "sessionId", "userId" FROM "Reply";
DROP TABLE "Reply";
ALTER TABLE "new_Reply" RENAME TO "Reply";
CREATE UNIQUE INDEX "Reply_providerMessageId_key" ON "Reply"("providerMessageId");
CREATE INDEX "Reply_clientProfileId_receivedAt_idx" ON "Reply"("clientProfileId", "receivedAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

