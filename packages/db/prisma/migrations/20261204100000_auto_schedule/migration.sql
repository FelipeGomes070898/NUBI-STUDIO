-- Postagem automática dos vídeos do Estúdio (aditiva).
ALTER TABLE "VideoProject" ADD COLUMN "publishMode" TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE "VideoProject" ADD COLUMN "publishTime" TEXT NOT NULL DEFAULT '08:30';
ALTER TABLE "VideoProject" ADD COLUMN "publishAt" TIMESTAMP(3);
ALTER TABLE "VideoProject" ADD COLUMN "timezone" TEXT;
ALTER TABLE "VideoProject" ADD COLUMN "publicationIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "VideoProject" ADD COLUMN "publishNote" TEXT;

ALTER TABLE "Publication" ADD COLUMN "autoScheduled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Publication" ADD COLUMN "videoProjectId" TEXT;
CREATE INDEX "Publication_videoProjectId_idx" ON "Publication"("videoProjectId");
