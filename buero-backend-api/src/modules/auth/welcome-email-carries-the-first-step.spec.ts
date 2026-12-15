import { buildWelcomeEmail } from "./auth-email.templates";

/**
 * Лист-привітання несе перший крок, а не саме привітання.
 *
 * Це рішення, яке легко втратити при наступному редагуванні тексту: лист
 * свідомо злитий із першим листом ланцюжка, щоб не слати двох привітань
 * поспіль і щоб посилання на безкоштовний модуль отримали всі - зокрема ті,
 * хто не давав згоди на розсилку і до ланцюжка не потрапить ніколи.
 */
describe("лист-привітання", () => {
  const build = (locale: "uk" | "en") =>
    buildWelcomeEmail({
      name: "Анна",
      locale,
      logoUrl: "https://buro-de.com/images/logo_email.png",
      siteUrl: "https://buro-de.com",
    });

  it.each(["uk", "en"] as const)("веде в каталог курсів (%s)", (locale) => {
    const mail = build(locale);

    expect(mail.html).toContain("https://buro-de.com/courses");
    expect(mail.text).toContain("https://buro-de.com/courses");
  });

  it.each(["uk", "en"] as const)("має кнопку, а не лише текст (%s)", (locale) => {
    expect(build(locale).html).toMatch(
      /<a href="https:\/\/buro-de\.com\/courses"[^>]*>/,
    );
  });

  it("не задвоює скісну риску, якщо siteUrl із нею", () => {
    const mail = buildWelcomeEmail({
      name: "Анна",
      locale: "uk",
      logoUrl: "logo.png",
      siteUrl: "https://buro-de.com/",
    });

    expect(mail.html).toContain("https://buro-de.com/courses");
    expect(mail.html).not.toContain("buro-de.com//courses");
  });

  it("каже, що перший модуль безкоштовний", () => {
    expect(build("uk").text).toMatch(/безкоштовн/i);
    expect(build("en").text).toMatch(/free/i);
  });

  it("лишається листом про реєстрацію, а не рекламою", () => {
    /**
     * Нижній рядок пояснює, чому лист прийшов. Він тут не з ввічливості: саме
     * він відрізняє службовий лист, який можна слати без згоди, від розсилки.
     */
    expect(build("uk").html).toContain("створив обліковий запис");
    expect(build("en").html).toContain("created a Büro.de account");
  });
});
