import { mediaPathFor, mediaUrlReplacer } from "./media-path";

const CLOUD = "cp84c1oz";
const CDN = "https://buro.b-cdn.net";
const at = (rest: string) => `https://res.cloudinary.com/${CLOUD}/${rest}`;

describe("where a Cloudinary file lives on Bunny", () => {
  it("drops the version and keeps the folders", () => {
    expect(
      mediaPathFor(at("video/upload/v1795589417/practice/m1/a.mp3"), CLOUD),
    ).toBe("video/practice/m1/a.mp3");
    expect(mediaPathFor(at("raw/upload/v1/materials/m1/b"), CLOUD)).toBe(
      "raw/materials/m1/b",
    );
  });

  it("sends a cover to its WebP copy, and only a cover", () => {
    expect(mediaPathFor(at("image/upload/v1/courses/c1.png"), CLOUD)).toBe(
      "image/courses/c1.webp",
    );
    expect(mediaPathFor(at("image/upload/v1/materials/m1/p.png"), CLOUD)).toBe(
      "image/materials/m1/p.png",
    );
  });

  it("leaves alone another account, a transformed address and any other site", () => {
    for (const url of [
      "https://res.cloudinary.com/demo/image/upload/v1/courses/c1.png",
      at("video/upload/vc_av1,q_auto/landing/dima-story-v1.mp4"),
      at("video/upload/q_auto/landing/dima-story-v1.mp4"),
      "https://example.com/a.png",
    ]) {
      expect(mediaPathFor(url, CLOUD)).toBeNull();
    }
  });
});

describe("addresses in an answer", () => {
  it("are corrected at any depth, inside text too, and nothing else changes", () => {
    const answer = {
      image_url: at("image/upload/v1/courses/c1.png"),
      materials: [{ audio_url: at("video/upload/v2/practice/m/a.mp3"), n: 3 }],
      html: `<img src="${at("image/upload/v1/materials/m/p.jpg")}"> і текст`,
      none: null,
      when: new Date(0),
    };
    expect(
      JSON.parse(JSON.stringify(answer, mediaUrlReplacer(CLOUD, CDN))),
    ).toEqual({
      image_url: `${CDN}/image/courses/c1.webp`,
      materials: [{ audio_url: `${CDN}/video/practice/m/a.mp3`, n: 3 }],
      html: `<img src="${CDN}/image/materials/m/p.jpg"> і текст`,
      none: null,
      when: "1970-01-01T00:00:00.000Z",
    });
  });
});
