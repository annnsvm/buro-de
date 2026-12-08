-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "capi_reported_at" TIMESTAMP(3),
ADD COLUMN     "client_user_agent" TEXT,
ADD COLUMN     "fbc" TEXT,
ADD COLUMN     "fbp" TEXT;
