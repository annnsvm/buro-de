import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  blobOf,
  clearTask,
  deleteTake,
  forgetDrafts,
  listTakes,
  MAX_AGE_MS,
  MAX_TAKES,
  putTake,
  sweepOldTakes,
  taskKeyFor,
  type VoiceTake,
} from '@/features/course-learning/PracticePanel/voiceDraftStore';

/**
 * Where a student's takes live while they decide which one to send.
 *
 * jsdom has no IndexedDB at all, which is why the store takes a factory and why these tests pass
 * a fresh one in. A fresh factory per test also means no test can see another's takes - the same
 * isolation a real browser gives one student against another.
 *
 * What is pinned: ten per task and not ten overall, the oldest goes first but never the one being
 * sent, takes of one task never reach another, a week-old take is swept, and a successful check
 * clears the task while a refused one deliberately does not.
 */
let factory: IDBFactory;

const TASK = taskKeyFor('user-1', 'element-voice-1');
const OTHER = taskKeyFor('user-1', 'element-voice-2');
const SOMEONE_ELSE = taskKeyFor('user-2', 'element-voice-1');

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

/**
 * Ids are scoped to the task, because the store is keyed by id alone.
 *
 * Without the prefix, filling two tasks wrote `t0` twice and the second overwrote the first -
 * which looked exactly like the store mixing tasks up, and was the helper's fault.
 */
const keep = (n: number, taskKey = TASK) =>
  Promise.all(
    Array.from({ length: n }, (_, at) =>
      putTake(take({ id: `${taskKey}#t${at}`, taskKey, createdAt: 1_000 + at }), { factory }),
    ),
  );

beforeEach(() => {
  forgetDrafts();
  factory = new IDBFactory();
});

describe('keeping takes', () => {
  it('keeps a take and reads it back', async () => {
    await expect(putTake(take({ id: 'only' }), { factory })).resolves.toBe('persisted');

    const kept = await listTakes(TASK, factory);

    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ id: 'only', seconds: 7, bytes: 800_000 });
  });

  /**
    * The bytes come back whole, which is the whole reason this is not localStorage.
    *
    * Stored as an ArrayBuffer rather than as a Blob: a browser handles either, but the test
    * double silently loses a Blob, which would have made this exact promise the one thing no
    * test could check.
    */
  it('keeps the recording itself, byte for byte', async () => {
    await putTake(take({ id: 'only' }), { factory });

    const [kept] = await listTakes(TASK, factory);

    expect(kept.audio.byteLength).toBe('opus bytes'.length);
    expect(new TextDecoder().decode(new Uint8Array(kept.audio))).toBe('opus bytes');

    // And the Blob the player and the upload are handed is rebuilt whole. Its contents are not
    // read back here: jsdom's Blob has no `text()`, and the line above already proved the bytes.
    const blob = blobOf(kept);
    expect(blob.size).toBe('opus bytes'.length);
    expect(blob.type).toBe('audio/webm');
  });

  it('lists them oldest first, the order they were recorded in', async () => {
    await keep(3);

    expect((await listTakes(TASK, factory)).map((row) => row.id)).toEqual(
      [0, 1, 2].map((at) => `${TASK}#t${at}`),
    );
  });

  it('holds ten', async () => {
    await keep(MAX_TAKES);

    expect(await listTakes(TASK, factory)).toHaveLength(MAX_TAKES);
  });
});

describe('when the eleventh arrives', () => {
  it('drops the oldest to make room', async () => {
    await keep(MAX_TAKES);

    await putTake(take({ id: 'newest', createdAt: 9_999 }), { factory });

    const kept = await listTakes(TASK, factory);
    expect(kept).toHaveLength(MAX_TAKES);
    expect(kept.map((row) => row.id)).not.toContain(`${TASK}#t0`);
    expect(kept.map((row) => row.id)).toContain('newest');
  });

  /**
   * Never the one the student has chosen to send. Dropping the selected take to make room for a
   * worse one is the one eviction that would actually lose them something.
   */
  it('never drops the take being sent, even when it is the oldest', async () => {
    await keep(MAX_TAKES);

    await putTake(take({ id: 'newest', createdAt: 9_999 }), {
      keepId: `${TASK}#t0`,
      factory,
    });

    const kept = await listTakes(TASK, factory);
    expect(kept.map((row) => row.id)).toContain(`${TASK}#t0`);
    expect(kept.map((row) => row.id)).not.toContain(`${TASK}#t1`);
  });

  /** Per task, so a student working through three tasks in a lesson keeps ten for each. */
  it('counts per task rather than overall', async () => {
    await keep(MAX_TAKES);
    await keep(MAX_TAKES, OTHER);

    expect(await listTakes(TASK, factory)).toHaveLength(MAX_TAKES);
    expect(await listTakes(OTHER, factory)).toHaveLength(MAX_TAKES);
  });
});

describe('whose takes are whose', () => {
  /** The key carries the person, so a shared browser never shows someone else's voice. */
  it('keeps two people on one browser apart', async () => {
    await putTake(take({ id: 'mine', taskKey: TASK }), { factory });
    await putTake(take({ id: 'theirs', taskKey: SOMEONE_ELSE }), { factory });

    expect((await listTakes(TASK, factory)).map((row) => row.id)).toEqual(['mine']);
    expect((await listTakes(SOMEONE_ELSE, factory)).map((row) => row.id)).toEqual(['theirs']);
  });

  it('keeps two tasks apart', async () => {
    await putTake(take({ id: 'first', taskKey: TASK }), { factory });
    await putTake(take({ id: 'second', taskKey: OTHER }), { factory });

    expect((await listTakes(TASK, factory)).map((row) => row.id)).toEqual(['first']);
  });
});

describe('clearing up', () => {
  it('forgets one take when the student deletes it', async () => {
    await keep(3);

    await deleteTake(`${TASK}#t1`, factory);

    expect((await listTakes(TASK, factory)).map((row) => row.id)).toEqual([
      `${TASK}#t0`,
      `${TASK}#t2`,
    ]);
  });

  /**
   * Called when a check comes back marked. Not when it comes back refused: `needs_more` and
   * `unavailable` are exactly the moments a student needs the other takes they made.
   */
  it('forgets every take of a task once it has been marked', async () => {
    await keep(4);
    await putTake(take({ id: 'elsewhere', taskKey: OTHER }), { factory });

    await clearTask(TASK, factory);

    expect(await listTakes(TASK, factory)).toEqual([]);
    expect(await listTakes(OTHER, factory)).toHaveLength(1);
  });

  it('sweeps anything older than a week on the way in', async () => {
    const now = Date.now();
    await putTake(take({ id: 'stale', createdAt: now - MAX_AGE_MS - 1 }), { factory });
    await putTake(take({ id: 'fresh', createdAt: now - 1_000 }), { factory });

    await expect(sweepOldTakes(now, factory)).resolves.toBe(1);
    expect((await listTakes(TASK, factory)).map((row) => row.id)).toEqual(['fresh']);
  });

  it('sweeps across every task, not just the one being opened', async () => {
    const now = Date.now();
    await putTake(take({ id: 'a', taskKey: TASK, createdAt: now - MAX_AGE_MS - 1 }), { factory });
    await putTake(take({ id: 'b', taskKey: OTHER, createdAt: now - MAX_AGE_MS - 1 }), { factory });

    await expect(sweepOldTakes(now, factory)).resolves.toBe(2);
  });

  it('leaves a take that is exactly a week old alone', async () => {
    const now = Date.now();
    await putTake(take({ id: 'borderline', createdAt: now - MAX_AGE_MS }), { factory });

    await expect(sweepOldTakes(now, factory)).resolves.toBe(0);
  });
});

describe('the key a take belongs to', () => {
  it('carries the person and the task', () => {
    expect(taskKeyFor('user-1', 'el-1')).toBe('user-1:el-1');
  });

  /** Only ever before the session has been read. It must not collide with a real id. */
  it('says so plainly when there is no session yet', () => {
    expect(taskKeyFor(null, 'el-1')).toBe('anon:el-1');
    expect(taskKeyFor(undefined, 'el-1')).toBe('anon:el-1');
  });
});
