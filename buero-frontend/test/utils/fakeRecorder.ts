import { vi } from 'vitest';

/**
 * The microphone jsdom does not have.
 *
 * jsdom ships no `MediaRecorder`, no `getUserMedia`, no `URL.createObjectURL` and no
 * `AudioContext`, so any test that records has to stand all of them up. It lives here rather
 * than in one spec because the screen's specs need the same four stubs, and a second copy would
 * drift the first time the hook changed. `voiceRecorderTakes.test.ts` keeps its own: it fills a
 * task to the brim to watch the eleventh take evict the oldest, and for that the takes have to
 * be minted at different moments, which a frozen clock cannot do.
 *
 * The clock is part of it on purpose. A take's length is measured as `Date.now()` at the stop
 * minus `Date.now()` at the start, so without a clock that can be moved every take in every test
 * is one second long - and one second is below the floor the screen refuses to send, which would
 * make the sending tests impossible to write honestly.
 */

export type FakeRecorder = {
  /** How many microphone tracks have been stopped. A take that leaves one running is a bug. */
  tracksStopped: () => number;
  createdUrls: () => string[];
  revokedUrls: () => string[];
  /** Moves the clock forward, so the next take is as long as the test says it is. */
  advance: (ms: number) => void;
  /** The microphone answers, or the student refuses it. */
  allow: () => void;
  refuse: () => void;
};

class FakeMediaRecorder {
  public state: 'inactive' | 'recording' = 'inactive';
  public mimeType = 'audio/webm';
  public ondataavailable: ((event: { data: Blob }) => void) | null = null;
  public onstop: (() => void) | null = null;

  constructor(public stream: MediaStream) {}

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['opus bytes'], { type: this.mimeType }) });
    this.onstop?.();
  }
}

export const installFakeRecorder = (): FakeRecorder => {
  let stopped = 0;
  let clock = 1_700_000_000_000;
  const created: string[] = [];
  const revoked: string[] = [];

  const stream = () =>
    ({
      getTracks: () => [
        {
          stop: () => {
            stopped += 1;
          },
        },
      ],
    }) as unknown as MediaStream;

  const setMicrophone = (value: { getUserMedia: () => Promise<MediaStream> }) => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value });
  };

  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  URL.createObjectURL = vi.fn((blob: Blob) => {
    const url = `blob:take-${created.length}-${blob.size}`;
    created.push(url);
    return url;
  }) as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn((url: string) => {
    revoked.push(url);
  }) as unknown as typeof URL.revokeObjectURL;

  const recorder: FakeRecorder = {
    tracksStopped: () => stopped,
    createdUrls: () => created,
    revokedUrls: () => revoked,
    advance: (ms) => {
      clock += ms;
    },
    allow: () => setMicrophone({ getUserMedia: vi.fn().mockResolvedValue(stream()) }),
    refuse: () =>
      setMicrophone({
        getUserMedia: vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError')),
      }),
  };

  recorder.allow();
  return recorder;
};
