import { createHash } from "node:crypto";
import sharp from "sharp";

export type BunnyConfig = {
  zone: string;
  password: string;
  /** Regional host; Frankfurt unless the zone was created elsewhere. */
  endpoint: string;
  /** Public address of the pull zone, without a trailing slash. */
  cdnUrl: string;
};

export type BunnyEntry = { size: number; checksum: string | null };

const DEFAULT_ENDPOINT = "storage.bunnycdn.com";
const TIMEOUT_MS = 120_000;

/** Accepts `buro.b-cdn.net`, with or without a scheme or a trailing slash. */
const asOrigin = (value: string): string =>
  `https://${value.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "")}`;

/**
 * Null until all three settings are present. A half-filled configuration counts as none, so
 * the site keeps using Cloudinary rather than sending visitors to an address that is not ready.
 */
export const readBunnyConfig = (
  get: (key: string) => string | undefined,
): BunnyConfig | null => {
  const zone = get("BUNNY_STORAGE_ZONE")?.trim();
  const password = get("BUNNY_STORAGE_PASSWORD")?.trim();
  const cdn = get("BUNNY_CDN_URL")?.trim();
  if (!zone || !password || !cdn) return null;
  return {
    zone,
    password,
    endpoint: asOrigin(get("BUNNY_STORAGE_ENDPOINT")?.trim() || DEFAULT_ENDPOINT),
    cdnUrl: asOrigin(cdn),
  };
};

/** What Cloudinary used to do on every request, done once: 1280 wide at most, WebP. */
export const shrinkCover = (buffer: Buffer): Promise<Buffer> =>
  sharp(buffer)
    .rotate()
    .resize({ width: 1280, withoutEnlargement: true })
    .webp({ quality: 84 })
    .toBuffer();

export const sha256 = (buffer: Buffer): string =>
  createHash("sha256").update(buffer).digest("hex").toUpperCase();

/** Bunny Storage over plain HTTP. */
export class BunnyStorage {
  constructor(private readonly config: BunnyConfig) {}

  publicUrl(path: string): string {
    return `${this.config.cdnUrl}/${path}`;
  }

  /** Bunny checks the checksum itself and refuses a file that arrived damaged. */
  async put(path: string, body: Buffer): Promise<string> {
    const response = await this.request("PUT", path, {
      headers: {
        "Content-Type": "application/octet-stream",
        Checksum: sha256(body),
      },
      body: new Uint8Array(body),
    });
    if (!response.ok) throw this.failure("upload", path, response);
    return this.publicUrl(path);
  }

  async get(path: string): Promise<Buffer> {
    const response = await this.request("GET", path);
    if (!response.ok) throw this.failure("download", path, response);
    return Buffer.from(await response.arrayBuffer());
  }

  async remove(path: string): Promise<void> {
    const response = await this.request("DELETE", path);
    if (!response.ok && response.status !== 404) {
      throw this.failure("delete", path, response);
    }
  }

  /** Files directly inside a folder, by name. An absent folder is an empty one. */
  async list(folder: string): Promise<Map<string, BunnyEntry>> {
    const response = await this.request("GET", `${folder}/`);
    if (response.status === 404) return new Map();
    if (!response.ok) throw this.failure("list", folder, response);
    const rows = (await response.json()) as Array<{
      ObjectName: string;
      Length: number;
      IsDirectory: boolean;
      Checksum?: string | null;
    }>;
    return new Map(
      rows
        .filter((row) => !row.IsDirectory)
        .map((row) => [
          row.ObjectName,
          { size: row.Length, checksum: row.Checksum ?? null },
        ]),
    );
  }

  private request(
    method: string,
    path: string,
    init: { headers?: Record<string, string>; body?: BodyInit } = {},
  ): Promise<Response> {
    return fetch(`${this.config.endpoint}/${this.config.zone}/${path}`, {
      method,
      body: init.body,
      headers: { AccessKey: this.config.password, ...init.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  private failure(action: string, path: string, response: Response): Error {
    return new Error(`Bunny ${action} ${path} -> HTTP ${response.status}`);
  }
}
