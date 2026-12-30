/**
 * Копіює все, що сайт бере з Cloudinary, у сховище Bunny.
 *
 *   npm run media:copy-to-bunny
 *
 * Потрібні в .env: CLOUDINARY_* і BUNNY_STORAGE_ZONE, BUNNY_STORAGE_PASSWORD, BUNNY_CDN_URL.
 *
 * У Cloudinary нічого не змінюється й не видаляється. Запускати можна скільки завгодно разів:
 * файл, який уже лежить у Bunny з тим самим розміром, пропускається.
 *
 * Куди лягає файл, вирішує те саме правило, за яким сервер потім замінює адреси
 * (src/storage/media-path.ts). Bunny звіряє контрольну суму кожного файлу під час
 * завантаження, а наприкінці скрипт питає кожну публічну адресу й порівнює розмір.
 */
import * as dotenv from "dotenv";
import { v2 as cloudinary } from "cloudinary";

import {
  BunnyStorage,
  readBunnyConfig,
  shrinkCover,
  type BunnyEntry,
} from "../src/storage/bunny-storage";
import { mediaPathFor } from "../src/storage/media-path";

dotenv.config({ quiet: true });

type Job = {
  path: string;
  sources: string[];
  cover: boolean;
  /** Розмір оригіналу; для обкладинок і фільмів невідомий наперед. */
  bytes: number | null;
};

const RESOURCE_TYPES = ["image", "video", "raw"] as const;
const PARALLEL = 4;

const cloudName = process.env.CLOUDINARY_CLOUD_NAME ?? "";
const apiKey = process.env.CLOUDINARY_API_KEY ?? "";
const apiSecret = process.env.CLOUDINARY_API_SECRET ?? "";
const bunnyConfig = readBunnyConfig((key) => process.env[key]);

/** Ті самі монтажі, які зараз віддає головна: оригінали вп'ятеро важчі. */
const FILMS: Array<[path: string, transformation: string, publicId: string]> = [
  ["film/dima-story-v1.av1.mp4", "vc_av1,q_auto", "landing/dima-story-v1"],
  ["film/dima-story-v1.mp4", "q_auto", "landing/dima-story-v1"],
  [
    "film/lesson-imperativ-v1.mp4",
    "w_1280,c_limit,q_auto",
    "landing/lesson-imperativ-v1",
  ],
];

async function listJobs(): Promise<Job[]> {
  const jobs: Job[] = FILMS.map(([path, transformation, publicId]) => ({
    path,
    sources: [
      `https://res.cloudinary.com/${cloudName}/video/upload/${transformation}/${publicId}.mp4`,
    ],
    cover: false,
    bytes: null,
  }));

  for (const type of RESOURCE_TYPES) {
    let cursor: string | undefined;
    let count = 0;
    do {
      const page = await cloudinary.api.resources({
        resource_type: type,
        type: "upload",
        max_results: 500,
        next_cursor: cursor,
      });
      for (const asset of page.resources) {
        /** Оригінали фільмів: сайт бере їхні стиснені версії, вони вже в списку. */
        if (type === "video" && asset.public_id.startsWith("landing/")) continue;
        const path = mediaPathFor(asset.secure_url, cloudName);
        if (!path) throw new Error(`Незрозуміла адреса: ${asset.secure_url}`);
        const cover = /^image\/courses\/[^/]+\.webp$/.test(path);
        jobs.push({
          path,
          sources: [
            asset.secure_url,
            /** PDF на безкоштовному тарифі буває закритий; підписане посилання його віддає. */
            cloudinary.utils.private_download_url(
              asset.public_id,
              asset.format ?? "",
              { resource_type: type, type: "upload" },
            ),
          ],
          cover,
          bytes: cover ? null : asset.bytes,
        });
        count += 1;
      }
      cursor = page.next_cursor;
    } while (cursor);
    console.log(`${type}: ${count} файлів`);
  }
  return jobs;
}

async function download(job: Job): Promise<Buffer> {
  let last = "";
  for (const url of job.sources) {
    const response = await fetch(url, { signal: AbortSignal.timeout(300_000) });
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    last = `Cloudinary HTTP ${response.status}`;
  }
  throw new Error(last);
}

/** Виконує роботу для кожного елемента, по кілька одночасно; збирає помилки, а не падає. */
async function forEach(
  jobs: Job[],
  work: (job: Job) => Promise<void>,
): Promise<string[]> {
  const queue = [...jobs];
  const failures: string[] = [];
  let done = 0;
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      try {
        await work(job);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        failures.push(`${job.path}: ${reason}`);
      }
      done += 1;
      if (done % 50 === 0) console.log(`   ${done}/${jobs.length}`);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return failures;
}

async function main(): Promise<void> {
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Немає ключів CLOUDINARY_* у .env");
  }
  if (!bunnyConfig) {
    throw new Error(
      "У .env потрібні BUNNY_STORAGE_ZONE, BUNNY_STORAGE_PASSWORD і BUNNY_CDN_URL",
    );
  }
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
  });
  const bunny = new BunnyStorage(bunnyConfig);

  const jobs = await listJobs();
  const sizes = new Map<string, number>();
  const folders = new Map<string, Promise<Map<string, BunnyEntry>>>();
  const existing = async (path: string) => {
    const cut = path.lastIndexOf("/");
    const folder = path.slice(0, cut);
    if (!folders.has(folder)) folders.set(folder, bunny.list(folder));
    return (await folders.get(folder))?.get(path.slice(cut + 1));
  };

  let copied = 0;
  let skipped = 0;
  console.log(`\nКопіюю ${jobs.length} файлів у Bunny`);
  const copyFailures = await forEach(jobs, async (job) => {
    const there = await existing(job.path);
    /** Обкладинку й фільм могли замінити під тим самим ім'ям, а розмір наперед невідомий. */
    if (there && job.bytes !== null && there.size === job.bytes) {
      sizes.set(job.path, there.size);
      skipped += 1;
      return;
    }
    const original = await download(job);
    if (job.bytes !== null && original.length !== job.bytes) {
      throw new Error(`завантажилось ${original.length} байтів із ${job.bytes}`);
    }
    const body = job.cover ? await shrinkCover(original) : original;
    await bunny.put(job.path, body);
    sizes.set(job.path, body.length);
    copied += 1;
  });
  console.log(`Скопійовано ${copied}, уже були на місці ${skipped}`);

  console.log("\nПеревіряю публічні адреси");
  const checkFailures = await forEach(
    jobs.filter((job) => sizes.has(job.path)),
    async (job) => {
      const response = await fetch(bunny.publicUrl(job.path), {
        method: "HEAD",
        headers: { "Accept-Encoding": "identity" },
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw new Error(`адреса відповідає ${response.status}`);
      const length = Number(response.headers.get("content-length"));
      if (length !== sizes.get(job.path)) {
        throw new Error(`розмір ${length} замість ${sizes.get(job.path)}`);
      }
    },
  );

  const failures = [...copyFailures, ...checkFailures];
  if (failures.length > 0) {
    console.error(`\nНЕ ГОТОВО, помилок: ${failures.length}`);
    failures.forEach((line) => console.error(`   ${line}`));
    process.exit(1);
  }
  console.log(`\nГОТОВО: усі ${jobs.length} файлів у Bunny і відкриваються.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
