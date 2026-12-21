/**
 * Довідка бота. /help і /admin: Ані й Міші повна, решті коротка.
 * ADMIN_COMMANDS і MEMBER_COMMANDS - меню команд, що з'являється по кнопці «/» у Telegram.
 */

export const MEMBER_HELP = [
  "Що вміє бот Büro.de Klub:",
  "",
  "/start - посилання в канал клубу (якщо доступ оплачено)",
  "/druh - твоє посилання, щоб запросити друга (йому 7 днів у подарунок, тобі 🥨 300)",
  "/help - ця довідка",
  "",
  "Кабінет відкривається кнопкою «Кабінет» внизу чату.",
  "Питання по оплаті: burode452@gmail.com",
].join("\n");

export const ADMIN_HELP = [
  "Команди для Ані й Міші",
  "",
  "👥 Доступ",
  "/dostup пошта 30 - відкрити клуб на 30 днів (3m = 3 місяці), продовжує, якщо доступ уже є",
  "/zabraty @olya - закрити доступ і прибрати з каналу",
  "/khto @olya - до якого числа доступ, брецелі",
  "",
  "🥨 Брецелі і драбина",
  "/zoom @olya @ivan 12345 - були на зустрічі (+10 🥨 кожному)",
  "/rol @olya Помилка тижня - роль на зустрічі (+20 🥨)",
  "/drabyna @olya 3 - нова ступінь драбини (брецелі за ступені нараховуються самі)",
  "/b @olya 30 за що - нарахувати (або /b @olya -30 списати)",
  "",
  "📋 Заявки з кабінету",
  "/zayavky - місії, магазин, подарунки рівнів, що чекають",
  "/ok 12 - підтвердити заявку (або кнопка під заявкою)",
  "/ni 12 причина - відхилити",
  "",
  "📅 Кабінет",
  "/misiya текст - місія тижня",
  "/zustrich 2027-01-10 10:00 - найближча зустріч (за Берліном)",
  "/zapys 1 https://… - запис зустрічі тижня 1…5",
  "",
  "🎭 Відкрита репетиція",
  "/repzoom https://zoom… - посилання, бот розішле його за годину",
  "/repbuly @olya 12345 - хто був (їм «дякую», іншим «не вийшло»)",
  "/rep - скільки записалось і було",
  "",
  "⚙️ Інше",
  "/id - твій Telegram id",
  "/druh - посилання-запрошення",
  "Переслати боту кружечок - отримаєш його id для привітання",
  "",
  "Замість @нік можна Telegram id або пошту.",
].join("\n");

export type BotCommand = { command: string; description: string };

export const MEMBER_COMMANDS: BotCommand[] = [
  { command: "start", description: "Посилання в канал клубу" },
  { command: "druh", description: "Запросити друга" },
  { command: "help", description: "Що вміє бот" },
];

export const ADMIN_COMMANDS: BotCommand[] = [
  { command: "help", description: "Усі команди" },
  { command: "dostup", description: "Відкрити або продовжити доступ" },
  { command: "zabraty", description: "Закрити доступ" },
  { command: "khto", description: "Статус учасника" },
  { command: "zoom", description: "Хто був на зустрічі" },
  { command: "rol", description: "Роль на зустрічі" },
  { command: "drabyna", description: "Ступінь драбини" },
  { command: "b", description: "Нарахувати брецелі" },
  { command: "zayavky", description: "Заявки з кабінету" },
  { command: "ok", description: "Підтвердити заявку" },
  { command: "ni", description: "Відхилити заявку" },
  { command: "misiya", description: "Місія тижня" },
  { command: "zustrich", description: "Найближча зустріч" },
  { command: "zapys", description: "Запис зустрічі" },
  { command: "repzoom", description: "Zoom відкритої репетиції" },
  { command: "repbuly", description: "Хто був на репетиції" },
  { command: "rep", description: "Записи на репетицію" },
  { command: "id", description: "Мій Telegram id" },
  { command: "druh", description: "Посилання-запрошення" },
];
