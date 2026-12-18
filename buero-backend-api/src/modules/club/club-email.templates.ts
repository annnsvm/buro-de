import {
  button,
  noteCard,
  paperLayout,
  paragraph,
} from "../mail/paper-layout";

const berlinDate = (date: Date): string =>
  new Intl.DateTimeFormat("uk-UA", {
    timeZone: "Europe/Berlin",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);

/**
 * Лист після оплати клубу.
 *
 * Сторінка після оплати вже показує кнопку в бота, але половина людей платить з телефона
 * і закриває вкладку. Лист - те саме посилання, яке лежить у скриньці й тоді.
 */
export function buildClubPaidEmail(opts: {
  siteUrl: string;
  joinUrl: string | null;
  paidUntil: Date;
  renewal: boolean;
}): { subject: string; html: string; text: string } {
  const subject = opts.renewal
    ? "Клуб продовжено"
    : "Ти в Büro.de Klub. Ось вхід";
  const title = opts.renewal ? "Клуб продовжено" : "Ласкаво просимо в клуб";

  const intro = opts.renewal
    ? `Дякуємо, оплату отримали. Твій доступ до клубу тепер до ${berlinDate(opts.paidUntil)}.`
    : `Дякуємо, оплату отримали! Доступ до клубу до ${berlinDate(opts.paidUntil)}.`;

  const how = opts.joinUrl
    ? "Натисни кнопку: відкриється наш бот у Telegram. Він дасть посилання в групу і впустить тебе автоматично."
    : "Посилання в групу надішлемо окремим листом, щойно вона відкриється.";

  const advice =
    "Перший крок на 5 хвилин: у групі відкрий «Почни тут», а потім напиши в «Знайомство» своє місто, рівень і для чого тобі німецька.";

  const parts = [paragraph(intro)];
  if (!opts.renewal) {
    parts.push(paragraph(how));
    if (opts.joinUrl) parts.push(button("Увійти в клуб", opts.joinUrl));
    parts.push(noteCard(advice, "Порада від Анни"));
  }

  const text = [
    intro,
    "",
    ...(opts.renewal ? [] : [how, opts.joinUrl ?? "", "", advice]),
  ].join("\n");

  return {
    subject,
    html: paperLayout({
      locale: "uk",
      siteUrl: opts.siteUrl,
      hero: "story",
      preheader: opts.renewal
        ? `Доступ до ${berlinDate(opts.paidUntil)}`
        : "Посилання в групу і перший крок на 5 хвилин",
      title,
      bodyHtml: parts.join("\n"),
      footerNote: "Ти отримав цей лист, бо оплатив участь у Büro.de Klub.",
    }),
    text,
  };
}
