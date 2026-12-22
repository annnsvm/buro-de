-- Подарунок першим 30 засновникам (15 хв у Zoom): бот надсилає посилання на запис у особисті один раз.
ALTER TABLE "club_members"
    ADD COLUMN "founder_gift_at" TIMESTAMP(3),
    ADD COLUMN "founder_gift_sent_at" TIMESTAMP(3);
