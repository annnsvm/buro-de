import { createHmac } from "node:crypto";
import { verifyWebAppInitData } from "./telegram.service";

/** Підписати initData так, як це робить Telegram, щоб перевірити нашу перевірку. */
const sign = (fields: Record<string, string>, token: string): string => {
  const check = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
};

describe("verifyWebAppInitData", () => {
  const token = "123:ABC";
  const now = 1_800_000_000;
  const fields = {
    auth_date: String(now - 60),
    query_id: "q1",
    user: JSON.stringify({ id: 42, first_name: "Аня" }),
  };

  it("accepts data signed with our bot token", () => {
    expect(verifyWebAppInitData(sign(fields, token), token, now)).toEqual({
      id: 42,
      first_name: "Аня",
    });
  });

  it("rejects data signed by another bot", () => {
    expect(verifyWebAppInitData(sign(fields, "999:XYZ"), token, now)).toBeNull();
  });

  it("rejects a forged user id", () => {
    const forged = sign(fields, token).replace("%3A42", "%3A43");
    expect(verifyWebAppInitData(forged, token, now)).toBeNull();
  });

  it("rejects data older than a week", () => {
    const old = { ...fields, auth_date: String(now - 8 * 24 * 60 * 60) };
    expect(verifyWebAppInitData(sign(old, token), token, now)).toBeNull();
  });
});
