import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearTask,
  deleteTake,
  forgetDrafts,
  listTakes,
  MAX_TAKES,
  putTake,
  sweepOldTakes,
  taskKeyFor,
  type VoiceTake,
} from '@/features/course-learning/PracticePanel/voiceDraftStore';

/**
 * The browsers that will not keep the takes.
 *
 * Its companion, `voiceDrafts.test.ts`, covers a store that works. This one covers the two ways
 * it does not: a browser with no IndexedDB (Safari's private windows have variously had none at
 * all, an `open` that throws, and an `open` that fires `blocked` and never settles) and a store
 * that is full.
 *
 * What is pinned: neither one ever throws at the screen, both leave recording and sending intact,
 * and a full store is given exactly one chance to make room - one, because a second failure means
 * the problem is not this task's ten takes, and a retry loop would stall the student behind a
 * browser that has already made up its mind.
 */

const TASK = taskKeyFor('user-1', 'element-voice-1');

const take = (over: Partial<VoiceTake> = {}): VoiceTake => ({
  id: over.id ?? `take-${Math.random().toString(36).slice(2)}`,
  taskKey: TASK,
  audio: new TextEncoder().encode('opus bytes').buffer as ArrayBuffer,
  mimeType: 'audio/webm',
  seconds: 7,
  bytes: 800_000,
  voicedShare: 0.6,
  createdAt: Date.now(),
  ...over,
});

beforeEach(() => {
  forgetDrafts();
});

describe('a browser that has no IndexedDB', () => {
  /**
   * The premise of the whole file, stated rather than assumed: jsdom ships no IndexedDB, so the
   * default path through the store is the one a private window takes.
   */
  it('is what jsdom gives us, so this is not a hypothetical', () => {
    expect(globalThis.indexedDB).toBeUndefined();
  });

  it('says so once, and says memory rather than failing', async () => {
    await expect(putTake(take())).resolves.toBe('memory');
  });

  it('lists nothing instead of throwing', async () => {
    await expect(listTakes(TASK)).resolves.toEqual([]);
  });

  it('lets every other call through quietly', async () => {
    await expect(deleteTake('whatever')).resolves.toBeUndefined();
    await expect(clearTask(TASK)).resolves.toBeUndefined();
    await expect(sweepOldTakes(Date.now())).resolves.toBe(0);
  });
});

/**
 * A store that refuses to write.
 *
 * Built by wrapping a working `fake-indexeddb` in a proxy whose `put` fails a set number of times
 * with a chosen error. Everything else - the indexes, the cursor, the transactions - is the real
 * thing, so each test measures one decision and nothing else.
 */
const quotaError = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError');

/** Not a full browser: an aborted transaction, which must never cost a recording. */
const otherError = () => new DOMException('The transaction was aborted.', 'AbortError');

type Attempts = { left: number; made: number; error: () => DOMException };

const failingRequest = (error: DOMException) => {
  const request = {
    error,
    onsuccess: null as null | (() => void),
    onerror: null as null | (() => void),
  };
  /** After the caller has had a chance to attach its handlers, exactly as a real request does. */
  queueMicrotask(() => request.onerror?.());
  return request as unknown as IDBRequest<IDBValidKey>;
};

const bound = <T extends object>(target: T, prop: string | symbol) => {
  const value = Reflect.get(target, prop) as unknown;
  return typeof value === 'function' ? (value as (...args: never[]) => unknown).bind(target) : value;
};

const brokenFactory = (attempts: Attempts): IDBFactory => {
  const real = new IDBFactory();

  const wrapStore = (store: IDBObjectStore) =>
    new Proxy(store, {
      get(target, prop) {
        if (prop === 'put') {
          return (value: VoiceTake) => {
            attempts.made += 1;
            if (attempts.left > 0) {
              attempts.left -= 1;
              return failingRequest(attempts.error());
            }
            return target.put(value);
          };
        }
        return bound(target, prop);
      },
    });

  const wrapTx = (tx: IDBTransaction) =>
    new Proxy(tx, {
      get(target, prop) {
        if (prop === 'objectStore') return (name: string) => wrapStore(target.objectStore(name));
        return bound(target, prop);
      },
      set(target, prop, value) {
        Reflect.set(target, prop, value);
        return true;
      },
    });

  const wrapDb = (db: IDBDatabase) =>
    new Proxy(db, {
      get(target, prop) {
        if (prop === 'transaction') {
          return (name: string, mode: IDBTransactionMode) =>
            wrapTx(target.transaction(name, mode));
        }
        return bound(target, prop);
      },
    });

  return new Proxy(real, {
    get(target, prop) {
      if (prop === 'open') {
        return (name: string, version: number) => {
          const request = target.open(name, version);
          return new Proxy(request, {
            get(inner, key) {
              if (key === 'result') return wrapDb(inner.result);
              return bound(inner, key);
            },
            set(inner, key, value) {
              Reflect.set(inner, key, value);
              return true;
            },
          });
        };
      }
      return bound(target, prop);
    },
  }) as IDBFactory;
};

const broken = (over: Partial<Attempts> = {}): Attempts => ({
  left: 0,
  made: 0,
  error: quotaError,
  ...over,
});

describe('a store that is out of room', () => {
  it('makes room once and keeps the take', async () => {
    const attempts = broken();
    const factory = brokenFactory(attempts);

    /** Ten takes written while the store still works, so there is an oldest to drop. */
    for (let at = 0; at < MAX_TAKES; at += 1) {
      await putTake(take({ id: `t${at}`, createdAt: 1_000 + at }), { factory });
    }
    attempts.left = 1;
    attempts.made = 0;

    const mode = await putTake(take({ id: 'newest', createdAt: 9_999 }), { factory });

    expect(mode).toBe('persisted');
    const kept = await listTakes(TASK, factory);
    expect(kept.map((row) => row.id)).toContain('newest');
    expect(kept.map((row) => row.id)).not.toContain('t0');
    /** Failed once, retried once, and stopped there. */
    expect(attempts.made).toBe(2);
  });

  /**
   * The defect this file found: the retry frees room by deleting a recording, and when the retry
   * fails anyway, that deletion bought nothing. So it is undone.
   */
  it('puts back the take the eviction cost when the retry fails anyway', async () => {
    const attempts = broken();
    const factory = brokenFactory(attempts);

    await putTake(take({ id: 'kept', createdAt: 1_000 }), { factory });

    /**
     * Two refusals and then room again: the write and its retry are turned away, and the take the
     * eviction cost fits back in. A browser right at the edge behaves exactly like this, because
     * the record being put back is one it had room for a moment ago.
     */
    attempts.left = 2;
    attempts.made = 0;

    const mode = await putTake(take({ id: 'doomed', createdAt: 2_000 }), { factory });

    expect(mode).toBe('memory');
    expect(attempts.made).toBe(3);
    const kept = await listTakes(TASK, factory);
    expect(kept.map((row) => row.id)).toEqual(['kept']);
  });

  it('gives up after one retry rather than looping', async () => {
    const attempts = broken({ left: Number.MAX_SAFE_INTEGER });
    const factory = brokenFactory(attempts);

    await putTake(take({ id: 'doomed', createdAt: 2_000 }), { factory });

    /** The write, one retry, and one attempt to put back what the eviction cost. No more. */
    expect(attempts.made).toBeLessThanOrEqual(3);
  });
});

describe('a write that fails for some other reason', () => {
  /**
   * An aborted transaction is not a full browser, and the retry would fail for the same reason.
   * Deleting a recording over it would cost the student a take and buy nothing at all.
   */
  it('deletes nothing and does not retry', async () => {
    const attempts = broken({ error: otherError });
    const factory = brokenFactory(attempts);

    await putTake(take({ id: 'kept', createdAt: 1_000 }), { factory });
    attempts.left = Number.MAX_SAFE_INTEGER;
    attempts.made = 0;

    const mode = await putTake(take({ id: 'refused', createdAt: 2_000 }), { factory });

    expect(mode).toBe('memory');
    expect(attempts.made).toBe(1);
    const kept = await listTakes(TASK, factory);
    expect(kept.map((row) => row.id)).toEqual(['kept']);
  });
});
