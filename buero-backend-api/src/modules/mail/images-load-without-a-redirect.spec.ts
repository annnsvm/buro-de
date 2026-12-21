import { emailAssetOrigin, emailImageBase, paperLayout } from "./paper-layout";

/**
 * Картинка в листі не має починатися з редиректу.
 *
 * `www.buro-de.com` відповідає 301-м на голий домен. Браузер по ньому йде, а проксі
 * поштових клієнтів - не кожен: лист, у якому Gmail малював усе, в iCloud прийшов
 * з порожніми прямокутниками. Тому адреси картинок ведуть одразу на кінцевий хост.
 */
describe("email images", () => {
  it("drop the www host, which answers with a redirect", () => {
    expect(emailAssetOrigin("https://www.buro-de.com")).toBe("https://buro-de.com");
    expect(emailImageBase("https://www.buro-de.com/")).toBe(
      "https://buro-de.com/images/email",
    );
  });

  it("leave every other host alone", () => {
    expect(emailAssetOrigin("http://localhost:5173")).toBe("http://localhost:5173");
    expect(emailAssetOrigin("https://buro-de.com")).toBe("https://buro-de.com");
    expect(emailAssetOrigin("https://wwwx.example.com")).toBe("https://wwwx.example.com");
  });

  it("builds the letter with the redirect-free host", () => {
    const html = paperLayout({
      locale: "uk",
      hero: "code",
      siteUrl: "https://www.buro-de.com",
      preheader: "Код",
      title: "Код підтвердження",
      bodyHtml: "<p>123456</p>",
      footerNote: "Це службовий лист.",
    });
    expect(html).toContain("https://buro-de.com/images/email/hero_code.jpg");
    expect(html).not.toContain("https://www.buro-de.com/images/email");
  });
});
