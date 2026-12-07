-- CreateEnum
CREATE TYPE "ApiMode" AS ENUM ('PLATFORM', 'BYOK');

-- AlterTable
ALTER TABLE "AIJob" ADD COLUMN     "platformPaid" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "AIProvider" ADD COLUMN     "isPlatform" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN     "apiMode" "ApiMode" NOT NULL DEFAULT 'PLATFORM';

