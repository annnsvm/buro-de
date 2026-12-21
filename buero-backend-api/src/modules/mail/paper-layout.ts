/**
 * Оформлення всіх листів Büro.de: «Паперовий стіл».
 *
 * Сітка, нотатка-шапка з німецьким словом, полароїд Ані зі скріпкою, стікери,
 * блок «Порада від Анни» і підпис із двома маленькими полароїдами. Цей дизайн
 * Анна обрала 15.12.2026 для всіх листів - і ланцюжка в Brevo, і службових.
 *
 * Шапки й стікери - картинки, а не HTML: Gmail не підвантажує шрифтів бренду
 * (Sora, Caveat), а в картинці вони вже є. Картинки лежать на сайті в
 * /images/email/, тож адреса будується від siteUrl - окремого хостингу не треба.
 * Без картинок лист читається повністю: увесь текст - звичайний HTML.
 */

export type PaperLocale = "uk" | "en";

/** Шапка листа - нотатка з німецьким словом поверх «столу». */
export type PaperHero =
  | "welcome"
  | "code"
  | "reset"
  | "course"
  | "refund"
  | "thanks"
  /** «Sag es falsch. Aber sag es.» - для листів про те, щоб заговорити. */
  | "story";

export const PAPER = {
  coral: "#e76e50",
  ink: "#0a0a0a",
  muted: "#6b6560",
  quiet: "#8a817c",
  page: "#f5ede8",
  card: "#fffcfa",
  note: "#fbfaf8",
  line: "#ece6e2",
};

const FONT = "'Inter','Helvetica Neue',Helvetica,Arial,sans-serif";
const HFONT = "'Montserrat','Sora','Helvetica Neue',Arial,sans-serif";
const HAND = "'Caveat','Segoe Print','Bradley Hand',cursive";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Звідки поштовик бере картинки листа.
 *
 * Адреса з `www.` на цьому сайті відповідає 301-м на голий домен, і саме там
 * картинка. Браузер по редиректу йде, а проксі поштовиків - не всі: iCloud
 * показував порожні прямокутники там, де Gmail малював усе. Тому для картинок
 * береться кінцевий хост, а не той, з якого починається редирект. Посилання в
 * тексті листа лишаються канонічними: клік по редиректу нічого не коштує.
 */
export function emailAssetOrigin(siteUrl: string): string {
  return siteUrl.replace(/\/$/, "").replace(/^(https?:\/\/)www\./i, "$1");
}

export function emailImageBase(siteUrl: string): string {
  return `${emailAssetOrigin(siteUrl)}/images/email`;
}

/** Абзац тексту. muted - для другорядного, як «код дійсний 15 хвилин». */
export function paragraph(text: string, opts: { muted?: boolean } = {}): string {
  const color = opts.muted ? PAPER.muted : PAPER.ink;
  return `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.6;color:${color};">${escapeHtml(text)}</p>`;
}

/** Коралова кнопка-«пігулка». href стоїть першим атрибутом - на це спираються тести. */
export function button(text: string, url: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="btn" style="margin:10px 0 22px;"><tr>
<td bgcolor="${PAPER.coral}" style="border-radius:40px;background:${PAPER.coral};mso-padding-alt:16px 34px;box-shadow:0 8px 18px rgba(231,110,80,.30);">
<a href="${escapeHtml(url)}" target="_blank" style="display:inline-block;padding:16px 34px;font-family:${FONT};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:40px;text-align:center;">${escapeHtml(text)}&nbsp;&nbsp;&rarr;</a>
</td></tr></table>`;
}

/** Код із шести цифр - на «аркуші» з кораловою смужкою, крупно, щоб легко переписати. */
export function codeBox(code: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 20px;background:${PAPER.note};border:1px solid ${PAPER.line};border-left:4px solid ${PAPER.coral};border-radius:6px;">
<tr><td align="center" style="padding:20px 16px;font-family:'Courier New',Courier,monospace;font-size:36px;line-height:1;letter-spacing:.3em;font-weight:700;color:${PAPER.ink};">${escapeHtml(code)}</td></tr></table>`;
}

/** Картка з кораловою смужкою зліва - для сум, «платити не треба» тощо. */
export function noteCard(text: string, label?: string): string {
  const head = label
    ? `<p style="margin:0 0 6px;font-family:${FONT};font-size:11px;letter-spacing:1.5px;font-weight:700;color:${PAPER.coral};text-transform:uppercase;">${escapeHtml(label)}</p>`
    : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 20px;background:${PAPER.note};border:1px solid ${PAPER.line};border-left:4px solid ${PAPER.coral};border-radius:6px;">
<tr><td style="padding:16px 20px;">${head}<p style="margin:0;font-family:${FONT};font-size:15px;line-height:1.55;color:${PAPER.ink};">${escapeHtml(text)}</p></td></tr></table>`;
}

export function paperLayout(opts: {
  locale: PaperLocale;
  siteUrl: string;
  hero: PaperHero;
  /** Прихований рядок-прев'ю, який поштовик показує поруч із темою. */
  preheader: string;
  title: string;
  bodyHtml: string;
  footerNote: string;
}): string {
  const img = emailImageBase(opts.siteUrl);
  const site = opts.siteUrl.replace(/\/$/, "");
  const uk = opts.locale === "uk";
  const privacy = uk ? "Політика конфіденційності" : "Privacy Policy";
  const terms = uk ? "Умови використання" : "Terms of Service";
  const sign = uk ? "Аня і Міша" : "Anya & Misha";
  const tagline = uk ? "Вивчай німецьку. Живи по-німецьки." : "Learn German. Live German.";
  const year = new Date().getFullYear();
  const link = `color:${PAPER.coral};font-weight:600;text-decoration:none;`;

  return `<!DOCTYPE html>
<html lang="${opts.locale}" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<title>${escapeHtml(opts.title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Montserrat:wght@800&family=Caveat:wght@700&display=swap" rel="stylesheet">
<style>
body{margin:0;padding:0;-webkit-text-size-adjust:100%;}
img{border:0;line-height:100%;outline:none;text-decoration:none;display:block;}
a{text-decoration:none;}
@media only screen and (max-width:620px){
 .wrap{width:100%!important;}
 .px{padding-left:22px!important;padding-right:22px!important;}
 .h1{font-size:26px!important;line-height:32px!important;}
 .btn a{display:block!important;}
}
</style>
</head>
<body style="margin:0;padding:0;background:${PAPER.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(opts.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAPER.page};">
<tr><td align="center" style="padding:24px 10px;">
<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;">
<tr><td style="background:${PAPER.card};border-radius:20px 20px 0 0;"><img src="${img}/hero_${opts.hero}.jpg" width="600" alt="${escapeHtml(opts.title)}" style="width:100%;max-width:600px;height:auto;border-radius:20px 20px 0 0;"></td></tr>
<tr><td class="px" style="background:${PAPER.card};padding:30px 44px 8px;">
<h1 class="h1" style="margin:0 0 18px;font-family:${HFONT};font-weight:800;font-size:30px;line-height:36px;color:${PAPER.ink};letter-spacing:-.5px;">${escapeHtml(opts.title)}</h1>
${opts.bodyHtml}
</td></tr>
<tr><td class="px" style="background:${PAPER.card};padding:14px 44px 34px;border-radius:0 0 20px 20px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="110" valign="middle"><img src="${img}/sign.png" width="100" alt="${escapeHtml(sign)}" style="width:100%;max-width:100px;height:auto;"></td>
<td valign="middle" style="padding-left:12px;font-family:${FONT};font-size:15px;line-height:1.4;color:${PAPER.ink};">
<span style="font-family:${HAND};font-size:24px;color:${PAPER.coral};">${sign}</span><br><span style="color:#777;font-size:13px;">Büro.de</span></td>
</tr></table>
</td></tr>
<tr><td class="px" style="padding:26px 40px 10px;background:${PAPER.page};font-family:${FONT};font-size:12px;line-height:1.6;color:${PAPER.quiet};text-align:center;">
<a href="https://www.instagram.com/buro.de.german/" style="${link}">Instagram</a>&nbsp;&nbsp;&nbsp;<a href="${site}" style="${link}">buro-de.com</a>&nbsp;&nbsp;&nbsp;<a href="mailto:burode452@gmail.com" style="${link}">burode452@gmail.com</a><br><br>
${escapeHtml(tagline)}<br>
<a href="${site}/privacy" style="color:${PAPER.quiet};text-decoration:underline;">${escapeHtml(privacy)}</a>&nbsp;&nbsp;&nbsp;<a href="${site}/terms" style="color:${PAPER.quiet};text-decoration:underline;">${escapeHtml(terms)}</a><br>
&copy; ${year} Büro.de<br><br>
<span style="font-size:11px;">${escapeHtml(opts.footerNote)}</span>
</td></tr>
</table></td></tr></table>
</body>
</html>`;
}
