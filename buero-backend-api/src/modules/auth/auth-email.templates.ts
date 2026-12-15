import {
  button,
  codeBox,
  noteCard,
  paperLayout,
  paragraph,
  type PaperHero,
} from "../mail/paper-layout";

type EmailLocale = "uk" | "en";

/**
 * Усі службові листи вбрані в «Паперовий стіл» (див. paper-layout.ts).
 * logoUrl лишається в параметрах, щоб не чіпати місця, звідки листи
 * збираються, але логотип тепер намальований у шапці-картинці.
 */
function layout(opts: {
  logoUrl: string;
  title: string;
  bodyHtml: string;
  siteUrl: string;
  footerNote: string;
  locale: EmailLocale;
  hero: PaperHero;
  preheader: string;
}): string {
  return paperLayout({
    locale: opts.locale,
    siteUrl: opts.siteUrl,
    hero: opts.hero,
    preheader: opts.preheader,
    title: opts.title,
    bodyHtml: opts.bodyHtml,
    footerNote: opts.footerNote,
  });
}

function greetingName(name: string | null | undefined, locale: EmailLocale): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  return locale === "uk" ? "друже" : "there";
}

export function buildVerificationEmail(opts: {
  name?: string | null;
  code: string;
  locale: EmailLocale;
  logoUrl: string;
  siteUrl: string;
}): { subject: string; html: string; text: string } {
  const locale = opts.locale;
  const name = greetingName(opts.name, locale);
  const title =
    locale === "uk" ? "Підтвердь свою email-адресу" : "Confirm your email address";
  const subject =
    locale === "uk" ? "Код підтвердження - Büro.de" : "Your Büro.de verification code";
  const intro =
    locale === "uk"
      ? `Привіт, ${name}! Щоб завершити реєстрацію на Büro.de, введи цей код:`
      : `Hi ${name}! To finish creating your Büro.de account, enter this code:`;
  const valid =
    locale === "uk"
      ? "Код дійсний 15 хвилин. Якщо ти не реєструвався - просто ігноруй цей лист."
      : "This code is valid for 15 minutes. If you did not try to sign up, ignore this email.";
  const footerNote =
    locale === "uk"
      ? "Ти отримав цей лист, бо хтось почав реєстрацію на Büro.de з цією адресою."
      : "You received this email because someone started a Büro.de registration with this address.";

  const bodyHtml = [
    paragraph(intro),
    codeBox(opts.code),
    paragraph(valid, { muted: true }),
  ].join("\n");

  return {
    subject,
    html: layout({
      logoUrl: opts.logoUrl,
      title,
      bodyHtml,
      siteUrl: opts.siteUrl,
      footerNote,
      locale,
      hero: "code",
      preheader: intro,
    }),
    text: [title, "", intro, opts.code, "", valid].join("\n"),
  };
}

/**
 * The code that lets someone back into an account they have paid for.
 *
 * Built like the verification email, down to the block of six digits, because to the
 * reader it is the same act: Büro.de sent me a number, I type the number. The one thing
 * it says that the other does not is what to do if the request was not theirs - a reset
 * email arriving unasked is the first sign that someone else knows the address.
 */
export function buildPasswordResetEmail(opts: {
  name?: string | null;
  code: string;
  locale: EmailLocale;
  logoUrl: string;
  siteUrl: string;
}): { subject: string; html: string; text: string } {
  const locale = opts.locale;
  const name = greetingName(opts.name, locale);
  const title = locale === "uk" ? "Відновлення пароля" : "Reset your password";
  const subject =
    locale === "uk" ? "Код для нового пароля - Büro.de" : "Your Büro.de password reset code";
  const intro =
    locale === "uk"
      ? `Привіт, ${name}! Щоб задати новий пароль на Büro.de, введи цей код:`
      : `Hi ${name}! To set a new Büro.de password, enter this code:`;
  const valid =
    locale === "uk"
      ? "Код дійсний 15 хвилин. Доки ти не введеш його, старий пароль працює далі."
      : "This code is valid for 15 minutes. Until you use it, your old password keeps working.";
  const notYou =
    locale === "uk"
      ? "Якщо це був не ти - нічого робити не треба, пароль лишається тим самим. Але варто перевірити, чи до твоєї пошти ніхто не має доступу."
      : "If this was not you, there is nothing to do and your password stays as it is - though it is worth checking that nobody else can read your email.";
  const footerNote =
    locale === "uk"
      ? "Ти отримав цей лист, бо хтось попросив відновити пароль до акаунта Büro.de з цією адресою."
      : "You received this email because someone asked to reset the Büro.de password for this address.";

  const bodyHtml = [
    paragraph(intro),
    codeBox(opts.code),
    paragraph(valid, { muted: true }),
    paragraph(notYou, { muted: true }),
  ].join("\n");

  return {
    subject,
    html: layout({
      logoUrl: opts.logoUrl,
      title,
      bodyHtml,
      siteUrl: opts.siteUrl,
      footerNote,
      locale,
      hero: "reset",
      preheader: intro,
    }),
    text: [title, "", intro, opts.code, "", valid, "", notYou].join("\n"),
  };
}

/**
 * The receipt a student gets when a course opens for them.
 *
 * WayForPay sends its own confirmation that money moved; this one says the thing the
 * bank cannot - which course, and where it now is. Before it existed the payment went
 * through and nothing arrived: the course simply appeared in the account of anyone who
 * thought to go and look, which reads less like a purchase than like a hope.
 *
 * The link goes to the course rather than to the catalogue, because the next thing anyone
 * wants after paying is the first lesson.
 */
export function buildPurchaseEmail(opts: {
  name?: string | null;
  courseTitle: string;
  amount: string;
  currency: string;
  courseUrl: string;
  locale: EmailLocale;
  logoUrl: string;
  siteUrl: string;
}): { subject: string; html: string; text: string } {
  const locale = opts.locale;
  const name = greetingName(opts.name, locale);
  const title = locale === "uk" ? "Курс відкрито" : "Your course is open";
  const subject =
    locale === "uk"
      ? `${opts.courseTitle} - курс відкрито`
      : `${opts.courseTitle} - your course is open`;
  const intro =
    locale === "uk"
      ? `Привіт, ${name}! Оплату отримано, курс «${opts.courseTitle}» уже у вашому навчанні.`
      : `Hi ${name}! Your payment went through and "${opts.courseTitle}" is now in your learning.`;
  const paid =
    locale === "uk"
      ? `Сплачено: ${opts.amount} ${opts.currency.toUpperCase()}`
      : `Paid: ${opts.amount} ${opts.currency.toUpperCase()}`;
  const cta = locale === "uk" ? "Почати навчання" : "Start learning";
  const keeps =
    locale === "uk"
      ? "Доступ безстроковий: курс лишається з вами, і повертатися до нього можна скільки завгодно."
      : "The course stays with you - there is no time limit, and you can come back to it as often as you like.";
  const footerNote =
    locale === "uk"
      ? "Ти отримав цей лист, бо оплатив курс на Büro.de."
      : "You received this email because you bought a course on Büro.de.";

  const bodyHtml = [
    paragraph(intro),
    noteCard(paid),
    button(cta, opts.courseUrl),
    paragraph(keeps, { muted: true }),
  ].join("\n");

  return {
    subject,
    html: layout({
      logoUrl: opts.logoUrl,
      title,
      bodyHtml,
      siteUrl: opts.siteUrl,
      footerNote,
      locale,
      hero: "course",
      preheader: intro,
    }),
    text: [title, "", intro, paid, "", cta + ": " + opts.courseUrl, "", keeps].join("\n"),
  };
}

/**
 * A course opened by hand, with no payment behind it.
 *
 * Deliberately not the purchase letter. That one says "your payment went through" and
 * prints an amount, which to someone who was given the course reads either as a mistake or
 * as a bill - and the one question they would write in to ask is whether they owe anything.
 * So this one says who opened it and that there is nothing to pay.
 */
export function buildCourseGrantedEmail(opts: {
  name?: string | null;
  courseTitle: string;
  courseUrl: string;
  locale: EmailLocale;
  logoUrl: string;
  siteUrl: string;
}): { subject: string; html: string; text: string } {
  const locale = opts.locale;
  const name = greetingName(opts.name, locale);
  const title = locale === "uk" ? "Курс відкрито" : "Your course is open";
  const subject =
    locale === "uk"
      ? `${opts.courseTitle} - курс відкрито`
      : `${opts.courseTitle} - your course is open`;
  const intro =
    locale === "uk"
      ? `Привіт, ${name}! Курс «${opts.courseTitle}» відкрито для вас - він уже у вашому навчанні.`
      : `Hi ${name}! "${opts.courseTitle}" has been opened for you and is now in your learning.`;
  const free =
    locale === "uk"
      ? "Платити нічого не треба - доступ відкрито викладачем."
      : "There is nothing to pay - your teacher opened it for you.";
  const cta = locale === "uk" ? "Почати навчання" : "Start learning";
  const keeps =
    locale === "uk"
      ? "Доступ безстроковий: курс лишається з вами, і повертатися до нього можна скільки завгодно."
      : "The course stays with you - there is no time limit, and you can come back to it as often as you like.";
  const footerNote =
    locale === "uk"
      ? "Ти отримав цей лист, бо тобі відкрили курс на Büro.de."
      : "You received this email because a course was opened for you on Büro.de.";

  const bodyHtml = [
    paragraph(intro),
    noteCard(free),
    button(cta, opts.courseUrl),
    paragraph(keeps, { muted: true }),
  ].join("\n");

  return {
    subject,
    html: layout({
      logoUrl: opts.logoUrl,
      title,
      bodyHtml,
      siteUrl: opts.siteUrl,
      footerNote,
      locale,
      hero: "course",
      preheader: intro,
    }),
    text: [title, "", intro, free, "", cta + ": " + opts.courseUrl, "", keeps].join("\n"),
  };
}

/**
 * The money went back, so the course closed.
 *
 * Sent because the alternative is a course quietly vanishing from "My learning", which reads
 * as the platform being broken rather than as the refund the student asked for. It says the
 * one thing they would otherwise write in to ask: their progress is still there.
 */
export function buildRefundEmail(opts: {
  name?: string | null;
  courseTitle: string;
  amount: string;
  currency: string;
  locale: EmailLocale;
  logoUrl: string;
  siteUrl: string;
}): { subject: string; html: string; text: string } {
  const locale = opts.locale;
  const name = greetingName(opts.name, locale);
  const title = locale === "uk" ? "Кошти повернено" : "Your refund is done";
  const subject =
    locale === "uk"
      ? `${opts.courseTitle} - кошти повернено`
      : `${opts.courseTitle} - your refund is done`;
  const intro =
    locale === "uk"
      ? `Привіт, ${name}! Кошти за курс «${opts.courseTitle}» повернуто, тому доступ до нього закрито.`
      : `Hi ${name}! The payment for "${opts.courseTitle}" has been returned, so the course is closed again.`;
  const paid =
    locale === "uk"
      ? `Повернено: ${opts.amount} ${opts.currency.toUpperCase()}`
      : `Returned: ${opts.amount} ${opts.currency.toUpperCase()}`;
  const keeps =
    locale === "uk"
      ? "Ваш прогрес збережено. Якщо колись придбаєте курс знову, навчання продовжиться з того місця, де ви зупинилися."
      : "Your progress is kept. If you buy the course again, you will carry on from where you stopped.";
  const bank =
    locale === "uk"
      ? "Гроші зараховуються банком зазвичай за кілька робочих днів."
      : "Banks usually take a few working days to post the money back."
  const footerNote =
    locale === "uk"
      ? "Ти отримав цей лист, бо повернув кошти за курс на Büro.de."
      : "You received this email because a course payment on Büro.de was returned.";

  const bodyHtml = [
    paragraph(intro),
    noteCard(paid),
    paragraph(keeps, { muted: true }),
    paragraph(bank, { muted: true }),
  ].join("\n");

  return {
    subject,
    html: layout({
      logoUrl: opts.logoUrl,
      title,
      bodyHtml,
      siteUrl: opts.siteUrl,
      footerNote,
      locale,
      hero: "refund",
      preheader: intro,
    }),
    text: [title, "", intro, paid, "", keeps, bank].join("\n"),
  };
}

export function buildWelcomeEmail(opts: {
  name?: string | null;
  locale: EmailLocale;
  logoUrl: string;
  siteUrl: string;
}): { subject: string; html: string; text: string } {
  const locale = opts.locale;
  const name = greetingName(opts.name, locale);
  const title = locale === "uk" ? "Вітаємо в Büro.de" : "Welcome to Büro.de";
  const subject =
    locale === "uk"
      ? "Твій перший модуль уже відкритий"
      : "Your first module is already open";
  const hello = locale === "uk" ? `Привіт, ${name}!` : `Hi ${name}!`;
  const body =
    locale === "uk"
      ? "Пошту підтверджено, акаунт твій. Перший модуль у кожному курсі відкритий безкоштовно - платити, щоб його пройти, не треба."
      : "Your address is confirmed and the account is yours. The first module of every course is open for free - you do not have to pay to work through it.";
  const next =
    locale === "uk"
      ? "Обери курс і пройди перший модуль сьогодні. Це близько пʼятнадцяти хвилин, і саме після них стає видно, чи підходить тобі такий формат."
      : "Pick a course and work through the first module today. It takes about fifteen minutes, and that is what shows you whether this way of learning suits you.";
  const cta = locale === "uk" ? "Обрати курс" : "Pick a course";
  const coursesUrl = `${opts.siteUrl.replace(/\/$/, "")}/courses`;
  const footerNote =
    locale === "uk"
      ? "Ти отримав цей лист, бо щойно створив обліковий запис на Büro.de."
      : "You received this email because you just created a Büro.de account.";

  const bodyHtml = [
    paragraph(hello),
    paragraph(body),
    paragraph(next, { muted: true }),
    button(cta, coursesUrl),
  ].join("\n");

  return {
    subject,
    html: layout({
      logoUrl: opts.logoUrl,
      title,
      bodyHtml,
      siteUrl: opts.siteUrl,
      footerNote,
      locale,
      hero: "welcome",
      preheader: body,
    }),
    text: [title, "", hello, body, next, "", cta + ": " + coursesUrl].join("\n"),
  };
}
