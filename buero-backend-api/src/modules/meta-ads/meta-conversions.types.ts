/** Те, що знає наш сервер про завершену покупку, перед перетворенням у подію Meta. */
export type MetaPurchaseEvent = {
  /** orderReference. Йде як event_id, щоб Meta склеїла серверну й браузерну події. */
  orderReference: string;
  /** Коли оплату підтвердили. Meta відкидає події старші за 7 днів. */
  paidAt: Date;
  value: number;
  /** ISO 4217 у верхньому регістрі. */
  currency: string;
  /** Сирий email. Хешується тут і ніколи не покидає сервер у відкритому вигляді. */
  email: string;
  /** Cookie Meta з браузера студента. Не хешуються. */
  fbp?: string | null;
  fbc?: string | null;
  clientUserAgent?: string | null;
  courseId?: string | null;
  courseTitle?: string | null;
};

/** Відповідь Graph API на /events. */
export type MetaEventsResponse = {
  events_received?: number;
  messages?: unknown[];
  fbtrace_id?: string;
};
