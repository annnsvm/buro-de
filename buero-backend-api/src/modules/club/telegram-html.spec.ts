import { toTelegramHtml } from "./telegram.service";

describe("toTelegramHtml", () => {
  it("links every Büro.de to our site", () => {
    expect(toTelegramHtml("Привіт! Це бот Büro.de Klub)")).toBe(
      'Привіт! Це бот <a href="https://www.buro-de.com">Büro.de</a> Klub)',
    );
  });

  it("escapes HTML and leaves plain urls as they are", () => {
    expect(toTelegramHtml("a < b & c > d\nhttps://www.buro-de.com/club")).toBe(
      "a &lt; b &amp; c &gt; d\nhttps://www.buro-de.com/club",
    );
  });
});
