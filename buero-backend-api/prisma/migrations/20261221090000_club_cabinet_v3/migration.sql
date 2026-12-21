-- Büro.de Klub v3: брецелі, драбина сміливості, анкета «Хто є хто», тест-маршрут, заявки, налаштування, запрошення.
ALTER TABLE "club_members"
    ADD COLUMN "pretzels" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "ladder_step" INTEGER NOT NULL DEFAULT -1,
    ADD COLUMN "city" TEXT,
    ADD COLUMN "profession" TEXT,
    ADD COLUMN "german_level" TEXT,
    ADD COLUMN "looking_for" TEXT,
    ADD COLUMN "display_name" TEXT,
    ADD COLUMN "about" TEXT,
    ADD COLUMN "show_in_directory" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "route_answers" JSONB,
    ADD COLUMN "referred_by_id" TEXT,
    ADD COLUMN "profile_filled_at" TIMESTAMP(3);

CREATE TABLE "club_pretzel_logs" (
    "id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "club_pretzel_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "club_pretzel_logs_member_id_created_at_idx" ON "club_pretzel_logs"("member_id", "created_at");
CREATE INDEX "club_pretzel_logs_created_at_idx" ON "club_pretzel_logs"("created_at");
ALTER TABLE "club_pretzel_logs" ADD CONSTRAINT "club_pretzel_logs_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "club_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "club_requests" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "member_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "cost" INTEGER NOT NULL DEFAULT 0,
    "text" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "done_at" TIMESTAMP(3),
    CONSTRAINT "club_requests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "club_requests_number_key" ON "club_requests"("number");
CREATE INDEX "club_requests_member_id_type_idx" ON "club_requests"("member_id", "type");
CREATE INDEX "club_requests_status_idx" ON "club_requests"("status");
ALTER TABLE "club_requests" ADD CONSTRAINT "club_requests_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "club_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "club_settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "club_settings_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "club_referrals" (
    "telegram_user_id" BIGINT NOT NULL,
    "referrer_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "club_referrals_pkey" PRIMARY KEY ("telegram_user_id")
);
