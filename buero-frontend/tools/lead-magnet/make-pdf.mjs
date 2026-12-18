/**
 * Збирає PDF із фразами в public/downloads.
 *
 * Малює той самий Chromium, що вже стоїть для e2e, тому шрифти, кирилиця й умляути
 * виходять такими самими, як на сайті. Запускати руками після правки frazy.html:
 *
 *   node tools/lead-magnet/make-pdf.mjs
 *
 * УВАГА: у public/downloads зараз лежить файл, який Аня зібрала сама, а не вивід цього
 * скрипта. Запуск перезапише його версією з frazy.html. Спершу спитай.
 */
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, 'frazy.html');
const out = resolve(here, '../../public/downloads/buero-de-frazy.pdf');

await mkdir(dirname(out), { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`file://${source}`, { waitUntil: 'networkidle' });
await page.emulateMedia({ media: 'print' });
await page.pdf({ path: out, format: 'A4', printBackground: true });
await browser.close();

console.log(`PDF: ${out}`);
