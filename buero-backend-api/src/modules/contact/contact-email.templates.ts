import { escapeHtml, paperLayout, paragraph } from "../mail/paper-layout";

type EmailCopy = {
  userSubject: string;
  userTitle: string;
  userBody: string;
  userNext: string;
  inboxSubject: string;
  footerTagline: string;
  privacy: string;
  terms: string;
  contactLabel: string;
  followLabel: string;
};

const COPY: Record<"uk" | "en", EmailCopy> = {
  uk: {
    userSubject: "Дякуємо за звернення - Büro.de",
    userTitle: "Дякуємо, що заповнили форму",
    userBody:
      "Ми отримали вашу заявку. Найближчим часом вона буде розглянута, і ми звʼяжемося з вами на цю email-адресу.",
    userNext:
      "Якщо питання термінове - напишіть нам напряму на burode452@gmail.com.",
    inboxSubject: "Нова заявка з форми звʼязку",
    footerTagline: "Вивчай німецьку. Живи по-німецьки.",
    privacy: "Політика конфіденційності",
    terms: "Умови використання",
    contactLabel: "Контакт",
    followLabel: "Ми в соцмережах",
  },
  en: {
    userSubject: "Thank you for contacting Büro.de",
    userTitle: "Thanks for submitting the form",
    userBody:
      "We received your request. Our team will review it shortly and get back to you at this email address.",
    userNext: "For urgent questions, email us directly at burode452@gmail.com.",
    inboxSubject: "New contact form submission",
    footerTagline: "Learn German. Live German.",
    privacy: "Privacy Policy",
    terms: "Terms of Service",
    contactLabel: "Contact",
    followLabel: "Follow us",
  },
};

const BRAND = {
  coralDark: "#C4553A",
  ink: "#1A1918",
  soft: "#F7F3F0",
};

/**
 * Обидва листи форми - у «Паперовому столі» (див. paper-layout.ts), як і решта
 * пошти Büro.de. logoUrl лишається в параметрах, щоб не чіпати contact.service.
 */
function layout(opts: {
  logoUrl: string;
  title: string;
  bodyHtml: string;
  copy: EmailCopy;
  siteUrl: string;
  year: number;
  language: "uk" | "en";
  preheader: string;
  footerNote: string;
}): string {
  return paperLayout({
    locale: opts.language,
    siteUrl: opts.siteUrl,
    hero: "thanks",
    preheader: opts.preheader,
    title: opts.title,
    bodyHtml: opts.bodyHtml,
    footerNote: opts.footerNote,
  });
}

export function buildUserConfirmationEmail(opts: {
  name: string;
  language: "uk" | "en";
  logoUrl: string;
  siteUrl: string;
}): { subject: string; html: string; text: string } {
  const copy = COPY[opts.language];

  const bodyHtml = [
    paragraph(opts.language === "uk" ? `Вітаємо, ${opts.name.trim() || "друже"}!` : `Hi ${opts.name.trim() || "there"},`),
    paragraph(copy.userBody),
    paragraph(copy.userNext, { muted: true }),
  ].join("\n");

  const html = layout({
    logoUrl: opts.logoUrl,
    title: copy.userTitle,
    bodyHtml,
    copy,
    siteUrl: opts.siteUrl,
    year: new Date().getFullYear(),
    language: opts.language,
    preheader: copy.userBody,
    footerNote:
      opts.language === "uk"
        ? "Ти отримав цей лист, бо заповнив форму на Büro.de."
        : "You received this email because you submitted a form on Büro.de.",
  });

  const text = [
    copy.userTitle,
    "",
    opts.language === "uk" ? `Вітаємо, ${opts.name}!` : `Hi ${opts.name},`,
    copy.userBody,
    copy.userNext,
    "",
    "burode452@gmail.com",
    "https://www.instagram.com/buro.de.german/",
    opts.siteUrl,
  ].join("\n");

  return { subject: copy.userSubject, html, text };
}

export function buildInboxNotificationEmail(opts: {
  name: string;
  email: string;
  message: string;
  subject?: string;
  language: "uk" | "en";
  logoUrl: string;
  siteUrl: string;
}): { subject: string; html: string; text: string } {
  const copy = COPY[opts.language];
  const topic = opts.subject?.trim() || (opts.language === "uk" ? "Звʼязок" : "Contact");

  const bodyHtml = `
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${BRAND.ink};">
      <strong>Тема:</strong> ${escapeHtml(topic)}
    </p>
    <p style="margin:0 0 8px;font-size:15px;line-height:1.6;color:${BRAND.ink};">
      <strong>Імʼя:</strong> ${escapeHtml(opts.name)}
    </p>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${BRAND.ink};">
      <strong>Email:</strong> <a href="mailto:${escapeHtml(opts.email)}" style="color:${BRAND.coralDark};">${escapeHtml(opts.email)}</a>
    </p>
    <p style="margin:0 0 8px;font-size:14px;font-weight:600;color:${BRAND.ink};">Повідомлення</p>
    <p style="margin:0;padding:14px 16px;background:${BRAND.soft};border-radius:12px;font-size:15px;line-height:1.6;color:${BRAND.ink};white-space:pre-wrap;">${escapeHtml(opts.message)}</p>
  `;

  const html = layout({
    logoUrl: opts.logoUrl,
    title: copy.inboxSubject,
    bodyHtml,
    copy,
    siteUrl: opts.siteUrl,
    year: new Date().getFullYear(),
    language: opts.language,
    preheader: `${opts.name}: ${topic}`,
    footerNote: "Службовий лист: нова заявка з форми звʼязку на Büro.de.",
  });

  const text = [
    copy.inboxSubject,
    `Subject: ${topic}`,
    `Name: ${opts.name}`,
    `Email: ${opts.email}`,
    "",
    opts.message,
  ].join("\n");

  return {
    subject: `${copy.inboxSubject}: ${opts.name}`,
    html,
    text,
  };
}
