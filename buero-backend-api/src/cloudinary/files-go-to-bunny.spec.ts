import { ConfigService } from "@nestjs/config";
import sharp from "sharp";
import { CloudinaryService } from "./cloudinary.service";

const SETTINGS = {
  CLOUDINARY_CLOUD_NAME: "cp84c1oz",
  BUNNY_STORAGE_ZONE: "buro",
  BUNNY_STORAGE_PASSWORD: "secret",
  BUNNY_CDN_URL: "buro.b-cdn.net/",
};
const STORAGE = "https://storage.bunnycdn.com/buro";

describe("files once Bunny is configured", () => {
  let service: CloudinaryService;
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    service = new CloudinaryService(new ConfigService(SETTINGS));
    fetchMock = jest
      .spyOn(global, "fetch")
      .mockImplementation(async () => new Response("bytes", { status: 201 }));
  });
  afterEach(() => fetchMock.mockRestore());

  const upload = (fileName: string, mimeType: string) =>
    service.uploadFile(Buffer.from("x"), {
      folder: "f",
      publicId: "id",
      fileName,
      mimeType,
    });

  it("stores a file and answers with its public address", async () => {
    const saved = await upload("Шпаргалка.PDF", "application/pdf");

    expect(fetchMock).toHaveBeenCalledWith(
      `${STORAGE}/files/f/id.pdf`,
      expect.objectContaining({
        method: "PUT",
        headers: expect.objectContaining({ AccessKey: "secret" }),
      }),
    );
    expect(saved).toEqual({
      url: "https://buro.b-cdn.net/files/f/id.pdf",
      publicId: "files/f/id.pdf",
      resourceType: "bunny",
    });
  });

  it("names an iPhone recording by what is inside, not by what it is called", async () => {
    expect((await upload("recording.webm", "audio/mp4")).url).toMatch(/\.m4a$/);
    expect(
      (await upload("recording.webm", "audio/webm;codecs=opus")).url,
    ).toMatch(/\.webm$/);
  });

  it("shrinks a cover and gives every new one a new address", async () => {
    const png = await sharp({
      create: { width: 2000, height: 1000, channels: 3, background: "red" },
    })
      .png()
      .toBuffer();

    const url = await service.uploadImage(png, {
      folder: "courses",
      publicId: "c1",
    });

    expect(url).toMatch(
      /^https:\/\/buro\.b-cdn\.net\/image\/courses\/c1-\d+\.webp$/,
    );
    const sent = Buffer.from(fetchMock.mock.calls[0][1].body);
    const meta = await sharp(sent).metadata();
    expect([meta.format, meta.width]).toEqual(["webp", 1280]);
  });

  it("finds and deletes both a new file and one copied from Cloudinary", async () => {
    const old =
      "https://res.cloudinary.com/cp84c1oz/image/upload/v1/materials/m/a.pdf";
    const file = { fileName: "a.pdf", mimeType: "application/pdf" };

    await service.downloadStoredFile({
      ...file,
      storageKey: "image:materials/m/a",
      url: old,
    });
    await service.downloadStoredFile({
      ...file,
      storageKey: "bunny:files/f/id.pdf",
      url: "https://buro.b-cdn.net/files/f/id.pdf",
    });
    await service.destroyFile("files/f/id.pdf", "bunny");

    expect(fetchMock.mock.calls.map(([url, init]) => [init.method, url])).toEqual(
      [
        ["GET", `${STORAGE}/image/materials/m/a.pdf`],
        ["GET", `${STORAGE}/files/f/id.pdf`],
        ["DELETE", `${STORAGE}/files/f/id.pdf`],
      ],
    );
  });

  it("does not report a file as saved when Bunny refused it", async () => {
    fetchMock.mockImplementation(async () => new Response("", { status: 401 }));
    await expect(upload("a.pdf", "application/pdf")).rejects.toThrow(
      "Failed to upload the file",
    );
  });
});
