-- Ціна відкриття і кількість місць за нею.
--
-- Обидва порожні на всіх наявних курсах: поки їх не заповнять, курс продається за
-- звичайною ціною і жодної знижки сайт не показує.
ALTER TABLE "courses" ADD COLUMN "opening_price" DECIMAL(10,2);
ALTER TABLE "courses" ADD COLUMN "opening_seats" INTEGER;
