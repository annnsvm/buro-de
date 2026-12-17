import { act, renderHook, waitFor } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  forgetDrafts,
  listTakes,
  MAX_TAKES,
  taskKeyFor,
} from '@/features/course-learning/PracticePanel/voiceDraftStore';
import {
  MIN_SECONDS,
  QUIET_SHARE,
  useVoiceRecorder,
} from '@/features/course-learning/PracticePanel/useVoiceRecorder';

/**
 * Recording several takes and keeping them.
 *
 * `REC` records once; this records up to ten and lets the student pick, which is the difference
 * between practising aloud and spending a check. The hook is tested rather than the screen
 * because the screen does not exist yet, and because what matters here is not what is drawn: it
 * is that the microphone is released, that the list and the store never disagree about how many
 * takes there are, and that a browser which cannot measure loudness never calls a take silent.
 *
 * jsdom has no `MediaRecorder`, no `AudioContext`, no `URL.createObjectURL` and a `Blob` that
 * cannot read itself, so all four are stood up here. That is also why the hook reads bytes with
 * `FileReader`: the modern method is missing in exactly the environment that has to test it.
 */

const TASK = taskKeyFor('user-1', 'element-voice-1');

let factory: IDBFactory;
let tracksStopped: number;
let created: string[];
let revoked: string[];

/** The recorder jsdom does not ship, in the one shape this hook uses. */
class FakeMediaRecorder {
  static last: FakeMediaRecorder | null = null;

  public state: 'inactive' | 'recording' = 'inactive';
  public mimeType = 'audio/webm';
  public ondataavailable: ((event: { data: Blob }) => void) | null = null;
  public onstop: (() => void) | null = null;

  constructor(public stream: MediaStream) {
    FakeMediaRecorder.last = this;
  }

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['opus bytes'], { type: this.mimeType }) });
    this.onstop?.();
  }
}

const stream = () =>
  ({
    getTracks: () => [
      {
        stop: () => {
          tracksStopped += 1;
        },
      },
    ],
  }) as unknown as MediaStream;

const allow = () => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn().mockResolvedValue(stream()) },
  });
};

const refuse = () => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError')) },
  });
};

beforeEach(() => {
  forgetDrafts();
  factory = new IDBFactory();
  tracksStopped = 0;
  created = [];
  revoked = [];
  FakeMediaRecorder.last = null;

  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  URL.createObjectURL = vi.fn((blob: Blob) => {
    const url = `blob:take-${created.length}-${blob.size}`;
    created.push(url);
    return url;
  }) as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn((url: string) => {
    revoked.push(url);
  }) as unknown as typeof URL.revokeObjectURL;
  allow();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const open = async () => {
  const hook = renderHook(() => useVoiceRecorder(TASK, { factory }));
  await waitFor(() => expect(hook.result.current.loaded).toBe(true));
  return hook;
};

const recordOne = async (hook: Awaited<ReturnType<typeof open>>) => {
  const before = hook.result.current.takes.length;
  await act(async () => {
    await hook.result.current.start();
  });
  await act(async () => {
    hook.result.current.stop();
  });
  await waitFor(() => expect(hook.result.current.takes.length).toBe(before + 1));
};

describe('recording a take', () => {
  it('keeps it, selects it and says it will survive a reload', async () => {
    const hook = await open();

    await recordOne(hook);

    const [take] = hook.result.current.takes;
    expect(take.taskKey).toBe(TASK);
    expect(take.audio.byteLength).toBe('opus bytes'.length);
    expect(hook.result.current.selectedId).toBe(take.id);
    expect(hook.result.current.mode).toBe('persisted');
    await waitFor(async () => expect(await listTakes(TASK, factory)).toHaveLength(1));
  });

  /**
   * The thing that is easy to get wrong and impossible to see: a track left running keeps the
   * browser's recording indicator on, and the student reasonably believes they are still heard.
   */
  it('releases the microphone the moment the take ends', async () => {
    const hook = await open();

    await recordOne(hook);

    expect(tracksStopped).toBe(1);
  });

  it('comes back to the takes that were already there', async () => {
    const first = await open();
    await recordOne(first);
    first.unmount();
    forgetDrafts();

    const again = await open();

    expect(again.result.current.takes).toHaveLength(1);
    expect(again.result.current.selectedId).toBe(again.result.current.takes[0].id);
  });

  it('reports a refused microphone as a choice, not a fault', async () => {
    refuse();
    const hook = await open();

    await act(async () => {
      await hook.result.current.start();
    });

    expect(hook.result.current.state).toBe('denied');
    expect(hook.result.current.takes).toHaveLength(0);
  });
});

describe('a browser that cannot record at all', () => {
  it('says so instead of offering a dead button', async () => {
    vi.stubGlobal('MediaRecorder', undefined);
    const hook = renderHook(() => useVoiceRecorder(TASK, { factory }));

    expect(hook.result.current.state).toBe('unsupported');

    await act(async () => {
      await hook.result.current.start();
    });
    expect(hook.result.current.takes).toHaveLength(0);
  });
});

describe('the eleventh take', () => {
  it('never makes the list and the store disagree', async () => {
    const hook = await open();

    /** Ten in hand; the eleventh is what is being measured. */
    for (let at = 0; at < MAX_TAKES; at += 1) {
      await recordOne(hook);
    }
    expect(hook.result.current.takes).toHaveLength(MAX_TAKES);
    const oldest = hook.result.current.takes[0].id;

    await act(async () => {
      await hook.result.current.start();
    });
    await act(async () => {
      hook.result.current.stop();
    });

    await waitFor(() =>
      expect(hook.result.current.takes.map((take) => take.id)).not.toContain(oldest),
    );
    expect(hook.result.current.takes).toHaveLength(MAX_TAKES);
    const stored = await listTakes(TASK, factory);
    expect(stored).toHaveLength(MAX_TAKES);
    expect(stored.map((take) => take.id)).not.toContain(oldest);
  });
});

describe('what the student is warned about', () => {
  it('refuses to send anything shorter than the floor', async () => {
    const hook = await open();
    const { tooShort } = hook.result.current;

    expect(tooShort({ seconds: MIN_SECONDS - 1 } as never)).toBe(true);
    expect(tooShort({ seconds: MIN_SECONDS } as never)).toBe(false);
  });

  it('marks a near-silent take without refusing it', async () => {
    const hook = await open();
    const { tooQuiet } = hook.result.current;

    expect(tooQuiet({ voicedShare: QUIET_SHARE - 0.01 } as never)).toBe(true);
    expect(tooQuiet({ voicedShare: QUIET_SHARE } as never)).toBe(false);
  });

  /**
   * jsdom has no `AudioContext`, which is exactly the case worth pinning: a browser that cannot
   * measure loudness must never be the reason a student is told their recording sounds empty.
   */
  it('never calls a take silent when it could not listen to it', async () => {
    const hook = await open();

    await recordOne(hook);

    const [take] = hook.result.current.takes;
    expect(take.voicedShare).toBe(1);
    expect(hook.result.current.tooQuiet(take)).toBe(false);
  });
});

describe('clearing up', () => {
  it('forgets one take and the memory it was holding', async () => {
    const hook = await open();
    await recordOne(hook);
    const [take] = hook.result.current.takes;
    const url = hook.result.current.urlFor(take);

    await act(async () => {
      await hook.result.current.remove(take.id);
    });

    expect(hook.result.current.takes).toHaveLength(0);
    expect(hook.result.current.selectedId).toBeNull();
    expect(revoked).toContain(url);
    expect(await listTakes(TASK, factory)).toHaveLength(0);
  });

  it('forgets every take of the task when the student asks', async () => {
    const hook = await open();
    await recordOne(hook);
    await recordOne(hook);

    await act(async () => {
      await hook.result.current.clearAll();
    });

    expect(hook.result.current.takes).toHaveLength(0);
    expect(await listTakes(TASK, factory)).toHaveLength(0);
  });

  /** Ten takes leak where one did not: a URL is made once per take and let go on the way out. */
  it('hands out one URL per take and revokes them when the block closes', async () => {
    const hook = await open();
    await recordOne(hook);
    const [take] = hook.result.current.takes;

    const first = hook.result.current.urlFor(take);
    const second = hook.result.current.urlFor(take);
    expect(second).toBe(first);
    expect(created).toHaveLength(1);

    hook.unmount();
    expect(revoked).toContain(first);
  });
});
