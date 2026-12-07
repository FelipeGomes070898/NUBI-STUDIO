-- CreateTable
CREATE TABLE "ChannelPrep" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "niche" TEXT NOT NULL DEFAULT '',
    "language" TEXT NOT NULL DEFAULT 'pt-BR',
    "audience" TEXT NOT NULL DEFAULT '',
    "contentType" TEXT NOT NULL DEFAULT '',
    "channelCreatedAt" TIMESTAMP(3),
    "isNewChannel" BOOLEAN NOT NULL DEFAULT true,
    "snapshot" JSONB,
    "snapshotAt" TIMESTAMP(3),
    "nicheReportId" TEXT,
    "plan" JSONB,
    "planAt" TIMESTAMP(3),
    "readyAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChannelPrep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChannelPrepItem" (
    "id" TEXT NOT NULL,
    "prepId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "stage" INTEGER NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "note" TEXT,
    "doneAt" TIMESTAMP(3),

    CONSTRAINT "ChannelPrepItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChannelPrepEvent" (
    "id" TEXT NOT NULL,
    "prepId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "actor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChannelPrepEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChannelPrep_accountId_key" ON "ChannelPrep"("accountId");

-- CreateIndex
CREATE INDEX "ChannelPrep_workspaceId_idx" ON "ChannelPrep"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelPrepItem_prepId_key_key" ON "ChannelPrepItem"("prepId", "key");

-- CreateIndex
CREATE INDEX "ChannelPrepEvent_prepId_createdAt_idx" ON "ChannelPrepEvent"("prepId", "createdAt");

-- AddForeignKey
ALTER TABLE "ChannelPrep" ADD CONSTRAINT "ChannelPrep_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "SocialAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelPrepItem" ADD CONSTRAINT "ChannelPrepItem_prepId_fkey" FOREIGN KEY ("prepId") REFERENCES "ChannelPrep"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelPrepEvent" ADD CONSTRAINT "ChannelPrepEvent_prepId_fkey" FOREIGN KEY ("prepId") REFERENCES "ChannelPrep"("id") ON DELETE CASCADE ON UPDATE CASCADE;

