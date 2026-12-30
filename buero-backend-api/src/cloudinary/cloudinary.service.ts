import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { v2 as cloudinary } from "cloudinary";
import {
  BunnyStorage,
  readBunnyConfig,
  shrinkCover,
} from "../storage/bunny-storage";
import { coverPath, mediaPathFor } from "../storage/media-path";

export type UploadImageOptions = {
  /** Папка в Cloudinary Media Library, напр. courses */
  folder: string;
  /** public_id (напр. courseId) - при overwrite повторне завантаження замінює ресурс */
  publicId: string;
};

export type UploadFileOptions = {
  folder: string;
  publicId: string;
  /** Original name and type. Bunny tells the browser what a file is by its extension. */
  fileName?: string | null;
  mimeType?: string | null;
};

export type UploadedFileResult = {
  url: string;
  publicId: string;
  resourceType: string;
};

export type DownloadStoredFileParams = {
  storageKey: string | null;
  url: string;
  fileName: string | null;
  mimeType: string | null;
};

const FORMAT_BY_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/zip": "zip",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/plain": "txt",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/webm": "webm",
  "video/webm": "webm",
  "video/mp4": "mp4",
};

/** Marks a storage key as a path on Bunny; Cloudinary keys start with image, video or raw. */
const BUNNY_KEY = "bunny";

@Injectable()
export class CloudinaryService implements OnModuleInit {
  private readonly logger = new Logger(CloudinaryService.name);

  /**
   * Set once Bunny is configured. New files then go there, and Cloudinary stays only as a
   * second place to look for an old one. Without it everything works as it did before.
   */
  private readonly bunny: BunnyStorage | null;

  constructor(private readonly configService: ConfigService) {
    const config = readBunnyConfig((key) => configService.get<string>(key));
    this.bunny = config ? new BunnyStorage(config) : null;
  }

  onModuleInit(): void {
    const cloudName = this.configService.get<string>("CLOUDINARY_CLOUD_NAME");
    const apiKey = this.configService.get<string>("CLOUDINARY_API_KEY");
    const apiSecret = this.configService.get<string>("CLOUDINARY_API_SECRET");

    if (!cloudName || !apiKey || !apiSecret) {
      if (this.bunny) return;
      this.logger.warn(
        "Cloudinary не налаштовано (CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET). Завантаження обкладинок не працюватиме.",
      );
      return;
    }

    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
    });
  }

  /**
   * Завантажує обкладинку й повертає її адресу.
   */
  async uploadImage(
    buffer: Buffer,
    options: UploadImageOptions,
  ): Promise<string> {
    if (this.bunny) return this.uploadCoverToBunny(this.bunny, buffer, options);

    const cloudName = this.configService.get<string>("CLOUDINARY_CLOUD_NAME");
    if (!cloudName) {
      throw new BadRequestException(
        "Cloudinary не налаштовано. Додайте CLOUDINARY_* у .env.",
      );
    }

    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: options.folder,
          public_id: options.publicId,
          overwrite: true,
          resource_type: "image",
        },
        (error, result) => {
          if (error) {
            this.logger.error("Cloudinary upload failed", error);
            reject(
              new InternalServerErrorException(
                "Не вдалося завантажити зображення в Cloudinary",
              ),
            );
            return;
          }
          const url = result?.secure_url ?? result?.url;
          if (!url) {
            reject(
              new InternalServerErrorException(
                "Cloudinary не повернув URL зображення",
              ),
            );
            return;
          }
          resolve(url);
        },
      );

      uploadStream.end(buffer);
    });
  }

  /**
   * Uploads an arbitrary file (PDF, image, document) with resource_type auto.
   */
  async uploadFile(
    buffer: Buffer,
    options: UploadFileOptions,
  ): Promise<UploadedFileResult> {
    if (this.bunny) return this.uploadFileToBunny(this.bunny, buffer, options);

    const cloudName = this.configService.get<string>("CLOUDINARY_CLOUD_NAME");
    if (!cloudName) {
      throw new BadRequestException(
        "Cloudinary is not configured. Add CLOUDINARY_* to .env.",
      );
    }

    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: options.folder,
          public_id: options.publicId,
          overwrite: false,
          resource_type: "auto",
        },
        (error, result) => {
          if (error) {
            this.logger.error("Cloudinary file upload failed", error);
            reject(this.mapUploadError(error));
            return;
          }
          const url = result?.secure_url ?? result?.url;
          const publicId = result?.public_id;
          const resourceType = result?.resource_type;
          if (!url || !publicId || !resourceType) {
            reject(
              new InternalServerErrorException(
                "Cloudinary did not return a file URL",
              ),
            );
            return;
          }
          resolve({ url, publicId, resourceType });
        },
      );

      uploadStream.end(buffer);
    });
  }

  /**
   * The name carries the moment of upload: the CDN keeps a file at an address it has seen, so
   * a new cover under the old name would go on showing the old picture.
   */
  private async uploadCoverToBunny(
    bunny: BunnyStorage,
    buffer: Buffer,
    options: UploadImageOptions,
  ): Promise<string> {
    let cover: Buffer;
    try {
      cover = await shrinkCover(buffer);
    } catch (error) {
      this.logger.warn("Cover could not be read as an image", error);
      throw new BadRequestException("Не вдалося прочитати зображення");
    }
    try {
      return await bunny.put(
        coverPath(`${options.publicId}-${Date.now()}`),
        cover,
      );
    } catch (error) {
      this.logger.error("Bunny cover upload failed", error);
      throw new InternalServerErrorException(
        "Не вдалося завантажити зображення",
      );
    }
  }

  private async uploadFileToBunny(
    bunny: BunnyStorage,
    buffer: Buffer,
    options: UploadFileOptions,
  ): Promise<UploadedFileResult> {
    const mimeType = options.mimeType?.split(";")[0].trim().toLowerCase() ?? null;
    /**
     * For sound the type wins over the name: the recorder calls every take `recording.webm`,
     * and on an iPhone what is inside is MP4. Safari will not play one served as the other.
     */
    const format =
      (mimeType && /^(audio|video)\//.test(mimeType) && FORMAT_BY_MIME[mimeType]) ||
      this.fileFormat(options.fileName ?? null, mimeType);
    const path = `files/${options.folder}/${options.publicId}${format ? `.${format}` : ""}`;
    try {
      const url = await bunny.put(path, buffer);
      return { url, publicId: path, resourceType: BUNNY_KEY };
    } catch (error) {
      this.logger.error("Bunny file upload failed", error);
      throw new InternalServerErrorException("Failed to upload the file");
    }
  }

  /** Where the file is on Bunny: written down for a new one, worked out for a copied one. */
  private bunnyPath(storageKey: string | null, url: string): string | null {
    if (storageKey?.startsWith(`${BUNNY_KEY}:`)) {
      return storageKey.slice(BUNNY_KEY.length + 1);
    }
    const cloudName = this.configService.get<string>("CLOUDINARY_CLOUD_NAME");
    return cloudName ? mediaPathFor(url, cloudName) : null;
  }

  /**
   * Fetches file bytes for a lesson attachment.
   * Prefers Cloudinary's signed Admin download URL so PDFs/ZIPs still work
   * when public CDN delivery is restricted on the free plan.
   */
  async downloadStoredFile(params: DownloadStoredFileParams): Promise<Buffer> {
    const path = this.bunny ? this.bunnyPath(params.storageKey, params.url) : null;
    if (this.bunny && path) {
      try {
        return await this.bunny.get(path);
      } catch (error) {
        this.logger.warn("Bunny download failed", error);
      }
    }

    const urls = this.buildDownloadUrls(params);
    if (urls.length === 0) {
      throw new BadGatewayException("Could not download the file.");
    }

    for (const url of urls) {
      try {
        const response = await fetch(url);
        if (response.ok) {
          return Buffer.from(await response.arrayBuffer());
        }
        this.logger.warn(
          `Attachment download HTTP ${response.status} from ${this.safeUrlForLog(url)}`,
        );
      } catch (error) {
        this.logger.warn("Attachment download fetch failed", error);
      }
    }

    throw new BadGatewayException("Could not download the file. Try again later.");
  }

  private buildDownloadUrls(params: DownloadStoredFileParams): string[] {
    const urls: string[] = [];
    const parsed = params.storageKey?.startsWith(`${BUNNY_KEY}:`)
      ? null
      : this.parseStorageKey(params.storageKey);
    const format = this.fileFormat(params.fileName, params.mimeType);

    if (parsed) {
      if (format) {
        try {
          urls.push(
            cloudinary.utils.private_download_url(parsed.publicId, format, {
              resource_type: parsed.resourceType,
              type: "upload",
              attachment: true,
              expires_at: Math.floor(Date.now() / 1000) + 120,
            }),
          );
        } catch (error) {
          this.logger.warn("Cloudinary private_download_url failed", error);
        }
      }

      urls.push(
        cloudinary.url(parsed.publicId, {
          resource_type: parsed.resourceType,
          type: "upload",
          sign_url: true,
          secure: true,
          flags: "attachment",
          ...(format ? { format } : {}),
        }),
      );
    }

    if (params.url && !urls.includes(params.url)) {
      urls.push(params.url);
    }
    return urls;
  }

  private parseStorageKey(
    storageKey: string | null,
  ): { resourceType: string; publicId: string } | null {
    if (!storageKey) return null;
    const separator = storageKey.indexOf(":");
    if (separator <= 0 || separator === storageKey.length - 1) return null;
    return {
      resourceType: storageKey.slice(0, separator),
      publicId: storageKey.slice(separator + 1),
    };
  }

  private fileFormat(fileName: string | null, mimeType: string | null): string {
    if (fileName?.includes(".")) {
      const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
      if (/^[a-z0-9]{1,8}$/.test(ext)) {
        return ext === "jpeg" ? "jpg" : ext;
      }
    }
    if (mimeType && FORMAT_BY_MIME[mimeType]) {
      return FORMAT_BY_MIME[mimeType];
    }
    return "";
  }

  private safeUrlForLog(url: string): string {
    try {
      const parsed = new URL(url);
      parsed.search = "";
      return parsed.toString();
    } catch {
      return "[invalid-url]";
    }
  }

  async destroyFile(
    publicId: string,
    resourceType: string,
    url = "",
  ): Promise<void> {
    const path = this.bunny
      ? this.bunnyPath(`${resourceType}:${publicId}`, url)
      : null;
    if (this.bunny && path) {
      try {
        await this.bunny.remove(path);
      } catch (error) {
        this.logger.error("Bunny delete failed", error);
      }
    }
    if (resourceType === BUNNY_KEY) return;

    const cloudName = this.configService.get<string>("CLOUDINARY_CLOUD_NAME");
    if (!cloudName) return;

    try {
      await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType,
      });
    } catch (error) {
      this.logger.error("Cloudinary destroy failed", error);
    }
  }

  private mapUploadError(error: unknown): Error {
    const httpCode =
      error && typeof error === "object" && "http_code" in error
        ? Number((error as { http_code?: number }).http_code)
        : undefined;
    const message =
      error && typeof error === "object" && "message" in error
        ? String((error as { message?: unknown }).message ?? "")
        : "";

    if (httpCode === 400 || /file size too large/i.test(message)) {
      return new BadRequestException(
        "File is too large. Maximum size is 10 MB.",
      );
    }
    return new InternalServerErrorException(
      "Failed to upload file to Cloudinary",
    );
  }
}
