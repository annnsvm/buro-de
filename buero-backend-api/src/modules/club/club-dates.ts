import type { ConfigService } from "@nestjs/config";
import type { Broadcast, Rehearsal } from "./club-chains.messages";
import { BROADCAST_TEXTS } from "./club-chains.messages";

/**
 * Дати запуску клубу. Усі беруться зі змінних Render, у коді дат немає: так запуск можна
 * посунути, нічого не перевипускаючи. Поки змінної немає, нічого не стається само:
 * продаж закритий, сторінка пише «скоро», бот не розсилає відкриття й не кличе на репетицію.
 *
 * CLUB_SALES_OPEN_AT    відкриття продажу (ISO, напр. 2027-01-10T10:00:00+01:00)
 * CLUB_SALES_CLOSE_AT   закриття вікна (необов'язково; без неї - разом із ціною засновника)
 * CLUB_REHEARSALS       відкриті репетиції через кому, по черзі rep1, rep2, ...
 */

const parse = (raw: string | undefined | null): Date | null => {
  const value = raw?.trim();
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const salesOpenAtFrom = (config: ConfigService): Date | null =>
  parse(config.get<string>("CLUB_SALES_OPEN_AT"));

export const salesCloseAtFrom = (config: ConfigService): Date | null =>
  parse(config.get<string>("CLUB_SALES_CLOSE_AT"));

const WEEKDAY_ACCUSATIVE = ["неділю", "понеділок", "вівторок", "середу", "четвер", "п'ятницю", "суботу"];

/** «неділю 10 січня» - як звучить у реченні «в ...», за Берліном. */
export const rehearsalLabel = (at: Date): string => {
  const parts = new Intl.DateTimeFormat("uk-UA", {
    timeZone: "Europe/Berlin",
    weekday: "short",
    day: "numeric",
    month: "long",
  }).formatToParts(at);
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const weekdayIndex = new Date(
    at.toLocaleString("en-US", { timeZone: "Europe/Berlin" }),
  ).getDay();
  return `${WEEKDAY_ACCUSATIVE[weekdayIndex]} ${day} ${month}`;
};

/** Дата за Берліном словами: «31 січня». */
export const berlinDayMonth = (at: Date): string =>
  new Intl.DateTimeFormat("uk-UA", { timeZone: "Europe/Berlin", day: "numeric", month: "long" }).format(at);

export const rehearsalsFrom = (config: ConfigService): Rehearsal[] => {
  const openAt = salesOpenAtFrom(config);
  return (config.get<string>("CLUB_REHEARSALS") ?? "")
    .split(",")
    .map((raw) => parse(raw))
    .filter((date): date is Date => Boolean(date))
    .map((date, index) => ({
      key: `rep${index + 1}`,
      at: date.toISOString(),
      label: rehearsalLabel(date),
      salesOpen: Boolean(openAt && date.getTime() >= openAt.getTime()),
    }));
};

const HOUR_MS = 60 * 60 * 1000;

/**
 * Розсилки набору рахуються від дат продажу: відкриття для своїх, через 48 годин для всіх,
 * і останній день перед закриттям о 10:00 за Берліном.
 */
export const broadcastsFrom = (config: ConfigService, founderDeadline: Date): Broadcast[] => {
  const openAt = salesOpenAtFrom(config);
  if (!openAt) return [];
  const closeAt =
    salesCloseAtFrom(config) ?? (openAt.getTime() < founderDeadline.getTime() ? founderDeadline : null);
  const list: Broadcast[] = [
    { key: "open48", at: openAt.toISOString(), text: (url) => BROADCAST_TEXTS.open48(url, berlinDayMonth(founderDeadline)) },
    { key: "openAll", at: new Date(openAt.getTime() + 48 * HOUR_MS).toISOString(), text: () => BROADCAST_TEXTS.openAll() },
  ];
  if (closeAt) {
    list.push({
      key: "lastCall",
      at: new Date(closeAt.getTime() - 14 * HOUR_MS).toISOString(),
      text: (url) => BROADCAST_TEXTS.lastCall(url, berlinDayMonth(closeAt)),
    });
  }
  return list;
};
