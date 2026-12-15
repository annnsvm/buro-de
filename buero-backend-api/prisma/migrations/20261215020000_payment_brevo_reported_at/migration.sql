-- Коли про покупку сказали Brevo. Nullable: усі наявні оплати ніколи туди не
-- йшли, і вдавати протилежне не можна - це змусило б ланцюжок замовкнути для
-- людей, про яких Brevo нічого не знає.
ALTER TABLE "payments" ADD COLUMN "brevo_reported_at" TIMESTAMP(3);
