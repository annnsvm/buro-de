-- AlterTable
ALTER TABLE "users" ADD COLUMN     "marketing_consent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "marketing_consent_at" TIMESTAMP(3),
ADD COLUMN     "marketing_consent_confirmed_at" TIMESTAMP(3),
ADD COLUMN     "marketing_consent_ip" TEXT,
ADD COLUMN     "marketing_consent_text" TEXT,
ADD COLUMN     "marketing_consent_version" TEXT,
ADD COLUMN     "marketing_unsubscribed_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "pending_registrations" ADD COLUMN     "marketing_consent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "marketing_consent_at" TIMESTAMP(3),
ADD COLUMN     "marketing_consent_ip" TEXT,
ADD COLUMN     "marketing_consent_text" TEXT,
ADD COLUMN     "marketing_consent_version" TEXT;
