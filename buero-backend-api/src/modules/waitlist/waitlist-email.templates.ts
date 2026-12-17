import { button, noteCard, paperLayout, paragraph } from "../mail/paper-layout";

type EmailLocale = "uk" | "en";

/**
 * Лист із подарунком за пошту.
 *
 * Сторінка віддає PDF одразу після надсилання, але половина людей закриває вікно,
 * не натиснувши кнопку: хтось на телефоні, хтось відволікся. Лист - це той самий
 * файл, який лежить у скриньці й тоді, коли вкладку вже закрито. Він же робить
 * першу адресу в списку теплою: людина отримала щось корисне ще до того, як їй
 * щось продали.
 *
 * Вкладення немає навмисно: PDF на 50 кілобайтів у вкладенні псує доставність
 * більше, ніж економить клік, і лежить він однаково на сайті.
 */
export function buildWaitlistGiftEmail(opts: {
  locale: EmailLocale;
  siteUrl: string;
  giftUrl: string;
  topic: "course" | "club";
  courseTitle: string | null;
}): { subject: string; html: string; text: string } {
  const uk = opts.locale === "uk";

  const subject = uk
    ? "Твій подарунок: 50 фраз, які рятують"
    : "Your gift: 50 phrases that save the day";
  const title = uk ? "Фрази, які рятують" : "Phrases that save the day";
  const preheader = uk
    ? "50 німецьких фраз для Amt, лікаря, роботи й сусідів"
    : "50 German phrases for the Amt, the doctor, work and neighbours";

  const intro = uk
    ? "Дякую, що залишив пошту. Ось подарунок: 50 німецьких фраз для Amt, лікаря, роботи й розмови з сусідом - для тих хвилин, коли слова ніби знаєш, а сказати не виходить."
    : "Thank you for leaving your email. Here is your gift: 50 German phrases for the Amt, the doctor, work and a chat with your neighbour - for the moments when you know the words but cannot say them.";

  const downloadLabel = uk ? "Завантажити PDF" : "Download the PDF";

  const nextLabel = uk ? "Що далі" : "What happens next";
  const next =
    opts.topic === "club"
      ? uk
        ? "Коли клуб відкриється, я напишу тобі одному з перших - у листі буде посилання на Telegram."
        : "When the club opens I will write to you among the first - that letter will carry the Telegram link."
      : opts.courseTitle
        ? uk
          ? `Коли курс «${opts.courseTitle}» вийде, я напишу тобі одному з перших.`
          : `When the "${opts.courseTitle}" course is out I will write to you among the first.`
        : uk
          ? "Коли курс вийде, я напишу тобі одному з перших."
          : "When the course is out I will write to you among the first.";

  const advice = uk
    ? "Порада: не вчи всі 50. Візьми по дві фрази з кожного розділу - ті, що знадобляться саме цього тижня, - і промов їх уголос кілька разів. Проговорені вголос фрази потім приходять самі."
    : "A tip: do not learn all fifty. Take two from each section - the ones you will need this week - and say them out loud a few times. Phrases you have spoken come back on their own.";

  const footerNote = uk
    ? "Ти отримав цей лист, бо залишив пошту в листі очікування Büro.de."
    : "You received this email because you joined the Büro.de waiting list.";

  const bodyHtml = [
    paragraph(intro),
    button(downloadLabel, opts.giftUrl),
    noteCard(next, nextLabel),
    paragraph(advice, { muted: true }),
  ].join("\n");

  const text = [intro, "", `${downloadLabel}: ${opts.giftUrl}`, "", next, "", advice].join("\n");

  return {
    subject,
    html: paperLayout({
      locale: opts.locale,
      siteUrl: opts.siteUrl,
      /**
       * «Sag es falsch. Aber sag es.» Шапка «DANKE - лист отримали, скоро відповімо»
       * обіцяла б відповідь, якої не буде: це лист із подарунком, а не на звернення.
       */
      hero: "story",
      preheader,
      title,
      bodyHtml,
      footerNote,
    }),
    text,
  };
}
