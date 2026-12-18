-- Büro.de Klub: учасники за поштою і їхні оплати через WayForPay.
CREATE TABLE "club_members" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "join_code" TEXT NOT NULL,
    "telegram_user_id" BIGINT,
    "telegram_username" TEXT,
    "paid_until" TIMESTAMP(3),
    "founder" BOOLEAN NOT NULL DEFAULT false,
    "reminder3_sent_at" TIMESTAMP(3),
    "reminder1_sent_at" TIMESTAMP(3),
    "removed_at" TIMESTAMP(3),
    "winback_sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "club_members_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "club_members_email_key" ON "club_members"("email");
CREATE UNIQUE INDEX "club_members_join_code_key" ON "club_members"("join_code");
CREATE UNIQUE INDEX "club_members_telegram_user_id_key" ON "club_members"("telegram_user_id");
CREATE INDEX "club_members_paid_until_idx" ON "club_members"("paid_until");

CREATE TABLE "club_payments" (
    "id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "order_reference" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "founder_price" BOOLEAN NOT NULL DEFAULT false,
    "period_start" TIMESTAMP(3),
    "period_end" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "club_payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "club_payments_order_reference_key" ON "club_payments"("order_reference");
CREATE INDEX "club_payments_member_id_idx" ON "club_payments"("member_id");

ALTER TABLE "club_payments" ADD CONSTRAINT "club_payments_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "club_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
