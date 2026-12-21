/**
 * Завантажує все, що лежить у Cloudinary, у папку на цьому комп'ютері.
 *
 * Сенс не в кредитах, а в тому, щоб питання «а якщо сервіс вимкнуть» перестало бути
 * питанням. Усе сховище проєкту - це обкладинки курсів, картинки матеріалів і аудіо
 * практики, разом менше пів гігабайта. Відео уроків тут немає взагалі: у базі лежить
 * `youtube_video_id`, тобто уроки живуть на YouTube, а не тут.
 *
 *   npm run backup:cloudinary                    -> ~/buero-backup/cloudinary
 *   npm run backup:cloudinary -- /Volumes/флешка -> куди скажеш
 *
 * Що робить:
 *   - бере список усіх файлів через Admin API, посторінково, щоб не впертися в 500;
 *   - зберігає кожен за його ж шляхом: materials/<курс>/<файл>.jpg лягає в таку саму
 *     папку, тож копію видно оком, а не лише скриптом;
 *   - завантажує оригінал, а не перетворену версію. Перетворення - це те, за що
 *     Cloudinary бере гроші, і відтворити його з оригіналу можна будь-коли, а оригінал
 *     з перетвореної копії - уже ні;
 *   - пропускає файл, який уже лежить на місці з тим самим розміром, тож перерваний
 *     запуск продовжується, а не починається спочатку;
 *   - пише manifest.json з public_id, розміром, датою й посиланням кожного файлу. Без
 *     нього папка з картинками - це просто папка з картинками: манифест каже, що чим
 *     було в Cloudinary.
 *
 * Ключі читаються з .env і нікуди не виводяться: ні в консоль, ні в манифест, ні в
 * імена файлів. Нічого в Cloudinary не змінюється й не видаляється - скрипт тільки читає.
 */
import { createWriteStream } from "node:fs";
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import * as dotenv from "dotenv";

dotenv.config();

/** Типи ресурсів, які Cloudinary розрізняє. Аудіо для нього - це video. */
const RESOURCE_TYPES = ["image", "video", "raw"] as const;
type ResourceType = (typeof RESOURCE_TYPES)[number];

type Asset = {
  public_id: string;
  format?: string;
  bytes?: number;
  created_at?: string;
  secure_url?: string;
  resource_type?: string;
};

const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
const apiKey = process.env.CLOUDINARY_API_KEY;
const apiSecret = process.env.CLOUDINARY_API_SECRET;

if (!cloudName || !apiKey || !apiSecret) {
  console.error(
    "Немає ключів Cloudinary у .env (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET).",
  );
  process.exit(1);
}

const auth =
  "Basic " + Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");
const adminBase = `https://api.cloudinary.com/v1_1/${cloudName}`;

const target = resolve(
  process.argv[2] ?? join(homedir(), "buero-backup", "cloudinary"),
);

const mb = (bytes: number) => (bytes / 1048576).toFixed(1);

/** Один запит до Admin API. Падіння тут - це справжня помилка, мовчати про неї не можна. */
async function admin(path: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${adminBase}${path}`, {
    headers: { Authorization: auth },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    throw new Error(`Admin API ${path} -> ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as Record<string, unknown>;
}

/**
 * Усі файли одного типу, сторінка за сторінкою.
 *
 * Admin API віддає максимум 500 за раз і курсор на наступну порцію. Без цього циклу
 * резервна копія мовчки обірвалася б на 501-му файлі - і саме так виглядає найгірша
 * резервна копія: та, яка начебто є.
 */
async function listAll(type: ResourceType): Promise<Asset[]> {
  const out: Asset[] = [];
  let cursor: string | undefined;
  do {
    const q = new URLSearchParams({ max_results: "500" });
    if (cursor) q.set("next_cursor", cursor);
    const page = await admin(`/resources/${type}?${q.toString()}`);
    out.push(...((page.resources as Asset[] | undefined) ?? []));
    cursor = page.next_cursor as string | undefined;
  } while (cursor);
  return out;
}

/** Куди лягає файл: той самий шлях, що й у Cloudinary, плюс тип ресурсу зверху. */
function pathFor(asset: Asset, type: ResourceType): string {
  const ext = asset.format ? `.${asset.format}` : "";
  const name = asset.public_id.endsWith(ext)
    ? asset.public_id
    : `${asset.public_id}${ext}`;
  return join(target, type, name);
}

/**
 * Завантаження через тимчасове ім'я.
 *
 * Обрив мережі посеред великого файлу інакше лишив би половину під правильним іменем, і
 * наступний запуск пропустив би її як готову. Назва стає остаточною лише коли файл
 * дописаний до кінця.
 */
async function download(url: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  const res = await fetch(url, { signal: AbortSignal.timeout(600_000) });
  if (!res.ok || !res.body) {
    throw new Error(`${res.status} ${res.statusText}`);
  }
  const tmp = `${to}.part`;
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(tmp));
  await rename(tmp, to);
}

async function alreadyThere(to: string, bytes?: number): Promise<boolean> {
  try {
    const info = await stat(to);
    return bytes == null || info.size === bytes;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  console.log(`Копія Cloudinary -> ${target}\n`);

  const manifest: Record<string, unknown>[] = [];
  let saved = 0;
  let skipped = 0;
  let savedBytes = 0;
  const failures: string[] = [];

  for (const type of RESOURCE_TYPES) {
    const assets = await listAll(type);
    if (assets.length === 0) {
      console.log(`${type}: порожньо`);
      continue;
    }
    const totalBytes = assets.reduce((s, a) => s + (a.bytes ?? 0), 0);
    console.log(`${type}: ${assets.length} шт, ${mb(totalBytes)} МБ`);

    for (const [i, asset] of assets.entries()) {
      const to = pathFor(asset, type);
      manifest.push({
        public_id: asset.public_id,
        resource_type: type,
        format: asset.format ?? null,
        bytes: asset.bytes ?? null,
        created_at: asset.created_at ?? null,
        url: asset.secure_url ?? null,
        saved_as: to.slice(target.length + 1),
      });

      if (await alreadyThere(to, asset.bytes)) {
        skipped += 1;
        continue;
      }
      if (!asset.secure_url) {
        failures.push(`${asset.public_id}: немає посилання`);
        continue;
      }
      try {
        await download(asset.secure_url, to);
        saved += 1;
        savedBytes += asset.bytes ?? 0;
      } catch (error) {
        failures.push(
          `${asset.public_id}: ${error instanceof Error ? error.message : String(error)}`,
        );
        continue;
      }
      if ((i + 1) % 25 === 0) {
        console.log(`   ${i + 1}/${assets.length}`);
      }
    }
  }

  await mkdir(target, { recursive: true });
  await writeFile(
    join(target, "manifest.json"),
    JSON.stringify(
      { cloud_name: cloudName, taken_at: new Date().toISOString(), assets: manifest },
      null,
      2,
    ),
    "utf8",
  );

  console.log(
    `\nЗавантажено ${saved} (${mb(savedBytes)} МБ), пропущено як наявні ${skipped}, усього в манифесті ${manifest.length}.`,
  );

  /**
   * Невдачі друкуються в кінці й роблять вихід ненульовим. Резервна копія, яка
   * промовчала про те, чого в ній немає, гірша за її відсутність: на неї розраховують.
   */
  if (failures.length > 0) {
    console.error(`\nНе вдалося завантажити ${failures.length}:`);
    failures.forEach((f) => console.error(`   ${f}`));
    process.exit(1);
  }
  console.log("Усе на місці.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
