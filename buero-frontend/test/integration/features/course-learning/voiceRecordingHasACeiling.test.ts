import { act, renderHook, waitFor } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { forgetDrafts, taskKeyFor } from '@/features/course-learning/PracticePanel/voiceDraftStore';
import {
  MAX_SECONDS,
  useVoiceRecorder,
} from '@/features/course-learning/PracticePanel/useVoiceRecorder';

/**
 * The recording stops itself before the server refuses it.
 *
 * The server's ceiling is in bytes - `VOICE_MAX_BYTES`, 1.5 MB - and multer enforces it before
 * any handler runs, so the refusal is a bare English `File too large` that arrives only after the
 * whole file has been uploaded. For a student on mobile data that is a long wait ending in a
 * sentence they cannot act on, for an answer they cannot get back.
 *
 * So the browser stops first. Two things have to hold for that to work, and both are here: the
 * bitrate is pinned, because left to itself Chrome encodes audio at around four times the rate
 * this assumes and would reach 1.5 MB in about a minute and a half; and the clock stops the
 * recorder at `MAX_SECONDS`, which at the pinned rate is well under half the ceiling.
 *
 * The timers are real and only the clock is moved. The hook checks the ceiling on its own 250 ms
 * beat, so moving `Date.now()` past the limit is enough to trip it - and `waitFor` runs on
 * `setInterval` itself, so a spec that faked the timers would hang before it recorded anything.
 */

const TASK = taskKeyFor('user-1', 'element-voice-capped');

let factory: IDBFactory;
let tracksStopped: number;
let clock: number;

/** The recorder jsdom does not ship, this time remembering how it was asked to encode. */
class FakeMediaRecorder {
  static last: FakeMediaRecorder | null = null;
  static refuseOptions = false;

  public state: 'inactive' | 'recording' = 'inactive';
  public mimeType = 'audio/webm';
  public ondataavailable: ((event: { data: Blob }) => void) | null = null;
  public onstop: (() => void) | null = null;

  constructor(
    public stream: MediaStream,
    public options?: MediaRecorderOptions,
  ) {
    if (options && FakeMediaRecorder.refuseOptions) {
      throw new DOMException('bitrate not supported', 'NotSupportedError');
    }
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

beforeEach(() => {
  forgetDrafts();
  factory = new IDBFactory();
  tracksStopped = 0;
  clock = 1_700_000_000_000;
  FakeMediaRecorder.last = null;
  FakeMediaRecorder.refuseOptions = false;

  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  URL.createObjectURL = vi.fn(() => 'blob:take') as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as unknown as typeof URL.revokeObjectURL;
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockResolvedValue({
        getTracks: () => [
          {
            stop: () => {
              tracksStopped += 1;
            },
          },
        ],
      } as unknown as MediaStream),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = async () => {
  const hook = renderHook(() => useVoiceRecorder(TASK, { factory }));
  await waitFor(() => expect(hook.result.current.loaded).toBe(true));
  return hook;
};

describe('a recording that runs long', () => {
  it('stops itself at the ceiling, keeps the take and frees the microphone', async () => {
    const hook = await open();

    await act(async () => {
      await hook.result.current.start();
    });
    expect(hook.result.current.state).toBe('recording');

    clock += (MAX_SECONDS + 1) * 1000;

    await waitFor(() => expect(hook.result.current.takes.length).toBe(1));
    expect(hook.result.current.capped).toBe(true);
    expect(hook.result.current.state).toBe('idle');
    /** A take that leaves the microphone on is the bug this guards. */
    expect(tracksStopped).toBe(1);
  });

  it('never claims to be longer than the ceiling', async () => {
    const hook = await open();

    await act(async () => {
      await hook.result.current.start();
    });
    /** A sleeping tab can report far more wall-clock time than the recorder ever encoded. */
    clock += 20 * 60 * 1000;

    await waitFor(() => expect(hook.result.current.takes.length).toBe(1));
    expect(hook.result.current.takes[0].seconds).toBe(MAX_SECONDS);
    expect(hook.result.current.seconds).toBe(MAX_SECONDS);
  });

  it('pins the bitrate, so the ceiling in bytes is reachable only by running long', async () => {
    const hook = await open();

    await act(async () => {
      await hook.result.current.start();
    });
    await act(async () => {
      hook.result.current.stop();
    });

    await waitFor(() => expect(hook.result.current.takes.length).toBe(1));
    const asked = FakeMediaRecorder.last?.options?.audioBitsPerSecond ?? 0;
    expect(asked).toBeGreaterThan(0);
    /** Whatever the number is, `MAX_SECONDS` of it has to fit inside the server's 1.5 MB. */
    expect((asked / 8) * MAX_SECONDS).toBeLessThan(1_572_864);
  });
});

describe('a recording the student stops', () => {
  it('is not reported as capped', async () => {
    const hook = await open();

    await act(async () => {
      await hook.result.current.start();
    });
    clock += 9_000;
    await act(async () => {
      hook.result.current.stop();
    });

    await waitFor(() => expect(hook.result.current.takes.length).toBe(1));
    expect(hook.result.current.capped).toBe(false);
    expect(hook.result.current.takes[0].seconds).toBe(9);
  });
});

describe('a browser that will not take the bitrate hint', () => {
  it('still records, at its own rate', async () => {
    FakeMediaRecorder.refuseOptions = true;
    const hook = await open();

    await act(async () => {
      await hook.result.current.start();
    });
    await act(async () => {
      hook.result.current.stop();
    });

    await waitFor(() => expect(hook.result.current.takes.length).toBe(1));
    /** Constructed without options rather than not at all: refusing a hint is not a failure. */
    expect(FakeMediaRecorder.last?.options).toBeUndefined();
    expect(hook.result.current.state).toBe('idle');
  });
});
