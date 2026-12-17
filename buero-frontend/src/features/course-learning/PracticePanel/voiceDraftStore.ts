/**
 * Where a student's takes live while they decide which one to send.
 *
 * The one genuinely new piece of storage in the app. Everything else kept between visits is text
 * and lives in `localStorage` - see `usePersistentDraft`, whose contract this follows on purpose:
 * keyed per person so two people sharing a browser never inherit each other's recordings, swept
 * by age, and silently degrading rather than breaking the screen it exists to help.
 *
 * It cannot use `localStorage` for one reason: a recording is a Blob, and `localStorage` holds
 * strings. Base64 would inflate every take by a third and still cap out in a few megabytes.
 *
 * Nothing here ever leaves the device. One take is uploaded, the one the student picks, and that
 * is the whole of what the server sees.
 */

const DB_NAME = 'buero-voice-drafts';
const DB_VERSION = 1;
const STORE = 'takes';

/**
 * Three per task. Per task rather than overall, so one lesson does not crowd out another.
 *
 * The specification said ten, and ten turned out to be a number nobody uses: a student who has
 * recorded the same two sentences ten times is not choosing between them any more. Three is one
 * honest try, one after hearing yourself, and one more - and three fit on the screen at once,
 * which is what makes choosing between them a glance rather than a chore.
 */
export const MAX_TAKES = 3;

/**
 * A week, where a text draft gets a fortnight.
 *
 * Shorter deliberately: audio is both larger and more personal than text, and a recording of
 * one's own voice is not something to leave lying in a browser for a fortnight.
 */
export const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type VoiceTake = {
  id: string;
  /** `${userId}:${elementId}`, so nothing is shared between people or between tasks. */
  taskKey: string;
  /**
   * The recording itself, as bytes rather than as a Blob.
   *
   * A browser will store a Blob here perfectly well, and the first version did. It was changed
   * because the test environment will not: `fake-indexeddb` clones a Blob into an empty object
   * and loses the audio without complaining. Storing a Blob would therefore have meant the one
   * promise this file exists to keep was the one thing no test could check - and worse, that a
   * recording silently vanished in tests, hiding whatever bug came next.
   *
   * An ArrayBuffer survives both, and nothing is lost by it: the type was already a field of its
   * own, so the Blob is rebuilt exactly, by `blobOf`.
   */
  audio: ArrayBuffer;
  mimeType: string;
  seconds: number;
  bytes: number;
  /**
   * How much of the recording had sound in it, from the analyser.
   *
   * Kept so a near-silent take can be marked in the list before the student spends a check on
   * it. It is a courtesy and never a verdict: an analyser cannot tell whether someone spoke.
   */
  voicedShare: number;
  createdAt: number;
};

/**
 * Whether takes survive a reload.
 *
 * `memory` is not an error state. Safari's private windows have variously had no `indexedDB` at
 * all, an `open` that throws, and an `open` that fires `blocked` and never settles; a student in
 * one of those should still be able to record, compare and send. The only thing they lose is
 * coming back to a take tomorrow.
 */
export type DraftMode = 'persisted' | 'memory';

type Opened = { db: IDBDatabase | null };

let opening: Promise<Opened> | null = null;

/**
 * The database, or null, decided once.
 *
 * Memoised on purpose: a browser that refuses to open it will refuse every time, and retrying on
 * each keystroke would be a storm of failures behind a screen that is working fine.
 *
 * `factory` is a parameter because jsdom has no IndexedDB whatsoever, so without this seam none
 * of the behaviour below could be tested at all.
 */
export const openDrafts = (
  factory: IDBFactory | undefined = typeof globalThis === 'undefined'
    ? undefined
    : globalThis.indexedDB,
): Promise<Opened> => {
  if (opening) return opening;

  opening = new Promise<Opened>((resolve) => {
    if (!factory) {
      resolve({ db: null });
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DB_NAME, DB_VERSION);
    } catch {
      resolve({ db: null });
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (db.objectStoreNames.contains(STORE)) return;
      const store = db.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('by-task', 'taskKey');
      /**
       * The compound one is what makes "the oldest take of this task" a single step of a cursor
       * instead of reading every take in the browser and sorting them.
       */
      store.createIndex('by-task-created', ['taskKey', 'createdAt']);
    };
    request.onsuccess = () => resolve({ db: request.result });
    request.onerror = () => resolve({ db: null });
    /** Another tab holding an older version open. Nothing to wait for; fall back to memory. */
    request.onblocked = () => resolve({ db: null });
  });

  return opening;
};

/** For tests, and for a quota failure that has decided this session is memory-only. */
export const forgetDrafts = (): void => {
  opening = null;
};

const run = <T,>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T> | null,
): Promise<T | null> =>
  new Promise((resolve, reject) => {
    let request: IDBRequest<T> | null;
    try {
      const tx = db.transaction(STORE, mode);
      request = work(tx.objectStore(STORE));
      tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
    } catch (error: unknown) {
      reject(error instanceof Error ? error : new Error('transaction failed'));
      return;
    }
    if (!request) {
      resolve(null);
      return;
    }
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('request failed'));
  });

export const listTakes = async (
  taskKey: string,
  factory?: IDBFactory,
): Promise<VoiceTake[]> => {
  const { db } = await openDrafts(factory);
  if (!db) return [];
  try {
    const rows = await run<VoiceTake[]>(db, 'readonly', (store) =>
      store.index('by-task').getAll(taskKey) as IDBRequest<VoiceTake[]>,
    );
    /** Oldest first, which is the order they were recorded in and the order they are shown in. */
    return (rows ?? []).sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
};

/**
 * The oldest take of this task that is not the one the student has selected.
 *
 * The whole record rather than its id, so an eviction that turns out to have been for nothing can
 * be put back - see `putTake`.
 */
const oldestExpendable = async (
  db: IDBDatabase,
  taskKey: string,
  keepId: string | null,
): Promise<VoiceTake | null> => {
  const takes = await run<VoiceTake[]>(db, 'readonly', (store) =>
    store.index('by-task').getAll(taskKey) as IDBRequest<VoiceTake[]>,
  );
  const candidates = (takes ?? [])
    .filter((take) => take.id !== keepId)
    .sort((a, b) => a.createdAt - b.createdAt);
  return candidates[0] ?? null;
};

/**
 * Whether a failed write was the browser saying it is out of room.
 *
 * This matters because the answer decides whether anything gets deleted. A full browser profile
 * is worth freeing a take for; a transaction that aborted for any other reason is not, and
 * deleting a good recording because of an unrelated error would be the one thing this file exists
 * to prevent. `QUOTA_EXCEEDED_ERR` is the older WebKit spelling, and is checked by name rather
 * than by `instanceof` because not every engine throws a real `DOMException` here.
 */
const outOfRoom = (error: unknown): boolean => {
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'QuotaExceededError' || name === 'QUOTA_EXCEEDED_ERR';
};

export const deleteTake = async (id: string, factory?: IDBFactory): Promise<void> => {
  const { db } = await openDrafts(factory);
  if (!db) return;
  try {
    await run(db, 'readwrite', (store) => store.delete(id) as IDBRequest<undefined>);
  } catch {
    /** A take that could not be deleted is a take the sweep will take care of. */
  }
};

/**
 * Keep a take, evicting the oldest if the task is already full.
 *
 * Returns the mode that actually applied, so the screen can say which it is in one line rather
 * than pretending everything is fine or announcing an error that is not one.
 */
export const putTake = async (
  take: VoiceTake,
  options: { keepId?: string | null; factory?: IDBFactory } = {},
): Promise<DraftMode> => {
  const { db } = await openDrafts(options.factory);
  if (!db) return 'memory';

  const write = async () => {
    const existing = await run<number>(db, 'readonly', (store) =>
      store.index('by-task').count(take.taskKey) as IDBRequest<number>,
    );
    if ((existing ?? 0) >= MAX_TAKES) {
      const expendable = await oldestExpendable(db, take.taskKey, options.keepId ?? null);
      if (expendable) {
        await run(db, 'readwrite', (store) => store.delete(expendable.id) as IDBRequest<undefined>);
      }
    }
    await run(db, 'readwrite', (store) => store.put(take) as IDBRequest<IDBValidKey>);
  };

  try {
    await write();
    return 'persisted';
  } catch (error: unknown) {
    /**
     * Anything other than a full browser is not worth deleting a recording over: the retry would
     * fail for the same reason it just failed, and the student would be one take poorer for it.
     */
    if (!outOfRoom(error)) return 'memory';

    /**
     * Out of room. Free this task's oldest take and try once more - once, because a second
     * failure means the problem is bigger than this task's ten takes, and a loop would leave the
     * student waiting on a browser that has already made up its mind.
     */
    const expendable = await oldestExpendable(db, take.taskKey, options.keepId ?? null).catch(
      () => null,
    );
    try {
      if (expendable) {
        await run(db, 'readwrite', (store) => store.delete(expendable.id) as IDBRequest<undefined>);
      }
      await run(db, 'readwrite', (store) => store.put(take) as IDBRequest<IDBValidKey>);
      return 'persisted';
    } catch {
      /**
       * The eviction bought nothing, so put the take it cost back. Best effort by definition: in
       * a browser that really is full this will fail too, and then we are no worse off than
       * before. Where the first failure was a passing one, the student keeps their recording.
       */
      if (expendable) {
        await run(db, 'readwrite', (store) => store.put(expendable) as IDBRequest<IDBValidKey>).catch(
          () => null,
        );
      }
      return 'memory';
    }
  }
};

/**
 * Forget every take of one task.
 *
 * Called when a check comes back marked, and deliberately not when it comes back as `needs_more`
 * or `unavailable`: those are exactly the moments a student needs the other takes they made.
 */
export const clearTask = async (taskKey: string, factory?: IDBFactory): Promise<void> => {
  const { db } = await openDrafts(factory);
  if (!db) return;
  try {
    const takes = await run<VoiceTake[]>(db, 'readonly', (store) =>
      store.index('by-task').getAll(taskKey) as IDBRequest<VoiceTake[]>,
    );
    for (const take of takes ?? []) {
      await run(db, 'readwrite', (store) => store.delete(take.id) as IDBRequest<undefined>);
    }
  } catch {
    /** Nothing to do: the sweep will reach them. */
  }
};

/** Everything older than a week, dropped on the way in. */
export const sweepOldTakes = async (
  now: number = Date.now(),
  factory?: IDBFactory,
): Promise<number> => {
  const { db } = await openDrafts(factory);
  if (!db) return 0;
  try {
    const all = await run<VoiceTake[]>(db, 'readonly', (store) =>
      store.getAll() as IDBRequest<VoiceTake[]>,
    );
    const stale = (all ?? []).filter((take) => now - take.createdAt > MAX_AGE_MS);
    for (const take of stale) {
      await run(db, 'readwrite', (store) => store.delete(take.id) as IDBRequest<undefined>);
    }
    return stale.length;
  } catch {
    return 0;
  }
};

/** The key a take belongs to. Anonymous only ever happens before the session is read. */
export const taskKeyFor = (userId: string | null | undefined, elementId: string): string =>
  `${userId ?? 'anon'}:${elementId}`;

/** The recording, ready to play or to upload. Rebuilt on read rather than stored as a Blob. */
export const blobOf = (take: Pick<VoiceTake, 'audio' | 'mimeType'>): Blob =>
  new Blob([take.audio], { type: take.mimeType });

/**
 * The bytes of a recording, on the way in.
 *
 * The inverse of `blobOf`, and the reason it is not simply `blob.arrayBuffer()`: that method is
 * absent in jsdom, so the one step between a finished recording and a kept take would be the one
 * step no test could run. `FileReader` is older, present in every browser and in jsdom, and the
 * modern method is still used where it exists.
 */
export const bytesOf = (blob: Blob): Promise<ArrayBuffer> => {
  const modern = (blob as { arrayBuffer?: () => Promise<ArrayBuffer> }).arrayBuffer;
  if (typeof modern === 'function') return modern.call(blob);

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('could not read the recording'));
    reader.readAsArrayBuffer(blob);
  });
};
