CREATE TYPE "ConvStatus" AS ENUM ('AI', 'NEEDS_HUMAN', 'HUMAN', 'CLOSED');
CREATE TYPE "MsgRole" AS ENUM ('CUSTOMER', 'ASSISTANT', 'STAFF', 'SYSTEM');

CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'WEB',
    "tokenHash" TEXT NOT NULL,
    "status" "ConvStatus" NOT NULL DEFAULT 'AI',
    "assignedToId" TEXT,
    "orderCode" TEXT,
    "handoffReason" TEXT,
    "trackAttempts" INTEGER NOT NULL DEFAULT 0,
    "failedAnswers" INTEGER NOT NULL DEFAULT 0,
    "dailyMessageDate" TEXT NOT NULL DEFAULT '',
    "dailyMessageCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" "MsgRole" NOT NULL,
    "content" TEXT NOT NULL,
    "toolCalls" JSONB,
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssistantDailyUsage" (
    "day" TEXT NOT NULL,
    "usedTokens" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AssistantDailyUsage_pkey" PRIMARY KEY ("day")
);

CREATE UNIQUE INDEX "Conversation_tokenHash_key" ON "Conversation"("tokenHash");
CREATE INDEX "Conversation_status_updatedAt_idx" ON "Conversation"("status", "updatedAt");
CREATE INDEX "Conversation_assignedToId_idx" ON "Conversation"("assignedToId");
CREATE INDEX "Message_conversationId_createdAt_idx" ON "Message"("conversationId", "createdAt");

ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_assignedToId_fkey"
  FOREIGN KEY ("assignedToId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Message" ADD CONSTRAINT "Message_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
