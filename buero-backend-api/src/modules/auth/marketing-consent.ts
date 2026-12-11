/**
 * Згода на маркетингові листи: канонічний текст чекбокса.
 *
 * DSGVO вимагає вміти довести не лише що людина погодилась, а й **на що саме** -
 * тобто який текст вона бачила в той момент. Тому текст живе тут, на сервері, а не
 * приходить з браузера разом із галочкою: присланому тексту не можна вірити, його
 * підмінить будь-хто з консоллю, і доказом він бути не може.
 *
 * Фронтенд малює цей самий текст зі своїх перекладів. Щоб дві копії не розійшлися,
 * тест звіряє їх дослівно - якщо хтось поправить формулювання лише в одному місці,
 * збірка впаде, а не тихо почне зберігати неправдивий доказ.
 *
 * Міняти текст на місці НЕ МОЖНА. Нове формулювання - це новий запис у
 * MARKETING_CONSENT_TEXTS з новою версією: у тих, хто погодився раніше, у базі
 * лежить стара версія, і вона мусить лишатися читабельною.
 */
export const MARKETING_CONSENT_VERSION = "v1";

type ConsentLocale = "uk" | "en";

const MARKETING_CONSENT_TEXTS: Record<string, Record<ConsentLocale, string>> = {
  v1: {
    uk:
      "Хочу отримувати листи з порадами, шпаргалками та новинами Büro.de. " +
      "Відписатися можна будь-коли",
    en:
      "I want to receive emails with tips, cheat sheets and news from Büro.de. " +
      "You can unsubscribe at any time",
  },
};

/** Текст, який людина бачила, за версією та мовою. */
export function marketingConsentText(
  locale: string | null | undefined,
  version: string = MARKETING_CONSENT_VERSION
): string {
  const texts = MARKETING_CONSENT_TEXTS[version];
  if (!texts) {
    throw new Error(`Unknown marketing consent version: ${version}`);
  }
  return locale === "uk" ? texts.uk : texts.en;
}

/** Усі версії, які коли-небудь діяли. Потрібно тестам і майбутньому аудиту. */
export function marketingConsentVersions(): string[] {
  return Object.keys(MARKETING_CONSENT_TEXTS);
}
