import { readFileSync } from "fs";
import { join } from "path";
import {
  MARKETING_CONSENT_VERSION,
  marketingConsentText,
  marketingConsentVersions,
} from "./marketing-consent";

/**
 * Текст згоди існує у двох місцях: тут його зберігають як доказ, а на фронтенді
 * показують людині. Це неминуче - бекенд не може малювати чекбокс, а фронтенду не
 * можна довіряти доказ. Небезпека в тому, що правку зроблять лише в одному з двох,
 * і система почне писати в базу, що людина погодилась на формулювання, якого вона
 * ніколи не бачила. Мовчки, і без жодного способу це помітити.
 *
 * Тому розбіжність ламає збірку.
 */
describe("текст згоди збігається з тим, що показує фронтенд", () => {
  const translation = (locale: string): Record<string, string> => {
    const path = join(
      __dirname,
      "../../../../buero-frontend/src/i18n/locales",
      locale,
      "translation.json",
    );
    return JSON.parse(readFileSync(path, "utf8")).auth;
  };

  it.each(["uk", "en"])("%s", (locale) => {
    expect(translation(locale).marketingConsent).toBe(
      marketingConsentText(locale),
    );
  });

  it("версія, яка діє, має текст", () => {
    expect(marketingConsentVersions()).toContain(MARKETING_CONSENT_VERSION);
    expect(marketingConsentText("uk").length).toBeGreaterThan(20);
  });

  it("невідома мова не валить запис, а дає англійську", () => {
    expect(marketingConsentText("de")).toBe(marketingConsentText("en"));
    expect(marketingConsentText(null)).toBe(marketingConsentText("en"));
  });

  it("невідома версія падає голосно, а не повертає порожнє", () => {
    expect(() => marketingConsentText("uk", "v999")).toThrow(
      /Unknown marketing consent version/,
    );
  });
});
