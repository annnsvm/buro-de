import { useCallback, useEffect, useRef, useState } from 'react';
import {
  blobOf,
  bytesOf,
  clearTask,
  deleteTake,
  type DraftMode,
  listTakes,
  MAX_TAKES,
  putTake,
  sweepOldTakes,
  type VoiceTake,
} from './voiceDraftStore';
import type { RecorderState } from './useRecorder';

/**
 * Recording for a spoken task that gets checked.
 *
 * `useRecorder` is left exactly as it is: `REC` depends on it, and it is single-take on purpose -
 * record, listen, compare, discard. This one keeps up to ten takes so the student can pick the
 * best, which is the whole difference between practising aloud and spending a check.
 *
 * Nothing here uploads anything. It records, keeps takes on the device, and hands the chosen one
 * to the caller; sending is the screen's business.
 */

/**
 * A take shorter than this is not sent at all.
 *
 * A courtesy, not a verdict - the server has its own floor and does not trust this one. It exists
 * because a half-second of fumbling for the stop button is never an answer, and finding that out
 * from the server costs the student a wait and the owner a transcription.
 */
export const MIN_SECONDS = 3;

/**
 * The recording stops itself here.
 *
 * The server refuses anything over `VOICE_MAX_BYTES` (1.5 MB), and that refusal arrives from
 * multer in English, after the whole file has been uploaded - on mobile data, after a long wait,
 * for an answer the student cannot get back. So the browser stops first, at a length it picks
 * itself, and says why.
 *
 * Three minutes is well inside the ceiling at the bitrate below: 32 kbit/s for 180 s is about
 * 720 KB, under half of it, so even a browser that ignores the bitrate hint and doubles the rate
 * still lands short of a refusal.
 */
export const MAX_SECONDS = 180;

/**
 * Pinned, because the default is not predictable and the ceiling is in bytes.
 *
 * Left to itself Chrome encodes audio at around 128 kbit/s, which fills 1.5 MB in roughly a
 * minute and a half - so an unpinned recorder would cut a two-minute answer short on the server
 * while the clock on screen said nothing was wrong. At 32 kbit/s Opus speech is clean, and it is
 * a transcript the recording is spent on, not a listening copy.
 */
const AUDIO_BITS_PER_SECOND = 32_000;

/** A browser that will not take the bitrate hint records at its own rate rather than not at all. */
const openRecorder = (stream: MediaStream): MediaRecorder => {
  try {
    return new MediaRecorder(stream, { audioBitsPerSecond: AUDIO_BITS_PER_SECOND });
  } catch {
    return new MediaRecorder(stream);
  }
};

/** Below this share of audible ticks a take is marked, never refused. */
export const QUIET_SHARE = 0.15;

/**
 * How loud a 250 ms slice has to be to count as audible.
 *
 * Deliberately low. The analyser's only job is to notice a microphone that was never on or a
 * student who never spoke; it is not a judge of whether what was said was worth saying, and a
 * threshold set high enough to be an opinion would start marking quiet speakers as silent.
 */
const AUDIBLE_RMS = 0.02;

/** The same 250 ms beat the clock already runs on, so one timer drives both. */
const TICK_MS = 250;

export type VoiceRecorder = {
  state: RecorderState;
  /** Seconds elapsed while recording - the only sign that anything is happening. */
  seconds: number;
  /** True when the last take ended because it hit `MAX_SECONDS`, not because the student stopped it. */
  capped: boolean;
  /** Oldest first, the order they were recorded in. */
  takes: VoiceTake[];
  /** Whether these survive a reload, so the screen can say which in one line. */
  mode: DraftMode;
  selectedId: string | null;
  selected: VoiceTake | null;
  /** True once the store has been read, so the list is not shown as empty before it is known. */
  loaded: boolean;
  full: boolean;
  start: () => Promise<void>;
  stop: () => void;
  select: (id: string) => void;
  remove: (id: string) => Promise<void>;
  /** Every take of this task, gone. Called when a check comes back marked, and by the student. */
  clearAll: () => Promise<void>;
  /** A playable URL, made on demand and revoked for you. */
  urlFor: (take: VoiceTake) => string;
  tooShort: (take: VoiceTake) => boolean;
  tooQuiet: (take: VoiceTake) => boolean;
};

const supported = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.MediaRecorder !== 'undefined' &&
  Boolean(navigator.mediaDevices?.getUserMedia);

type AudioContextCtor = typeof AudioContext;

/** Safari still only has the prefixed one, and a missing analyser must never be an error. */
const audioContextCtor = (): AudioContextCtor | null => {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
};

/**
 * Counts how much of a recording had sound in it.
 *
 * Returns null when the browser has no `AudioContext`, and the caller then reports a share of 1.
 * That is the deliberate direction to fail in: an analyser that is not there must never be the
 * reason a student is told their recording sounds empty.
 */
const openAnalyser = (
  stream: MediaStream,
): { read: () => boolean; close: () => void } | null => {
  const Ctor = audioContextCtor();
  if (!Ctor) return null;
  try {
    const context = new Ctor();
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    context.createMediaStreamSource(stream).connect(analyser);
    const frame = new Uint8Array(analyser.fftSize);

    return {
      read: () => {
        analyser.getByteTimeDomainData(frame);
        let sum = 0;
        for (const sample of frame) {
          /** Bytes are centred on 128, so the deviation from it is the signal. */
          const centred = (sample - 128) / 128;
          sum += centred * centred;
        }
        return Math.sqrt(sum / frame.length) > AUDIBLE_RMS;
      },
      close: () => {
        void context.close().catch(() => null);
      },
    };
  } catch {
    return null;
  }
};

export const useVoiceRecorder = (
  taskKey: string,
  options: { factory?: IDBFactory } = {},
): VoiceRecorder => {
  const { factory } = options;
  const [state, setState] = useState<RecorderState>(() => (supported() ? 'idle' : 'unsupported'));
  const [seconds, setSeconds] = useState(0);
  const [capped, setCapped] = useState(false);
  const [takes, setTakes] = useState<VoiceTake[]>([]);
  const [mode, setMode] = useState<DraftMode>('persisted');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const tick = useRef<number | null>(null);
  const analyser = useRef<ReturnType<typeof openAnalyser>>(null);
  const ticks = useRef({ total: 0, voiced: 0 });
  /** One object URL per take, made when something asks to play it and revoked on the way out. */
  const urls = useRef(new Map<string, string>());
  /** The chosen take is never the one eviction drops, and state cannot be read from a callback. */
  const chosen = useRef<string | null>(null);

  const release = useCallback(() => {
    recorder.current?.stream.getTracks().forEach((track) => track.stop());
    recorder.current = null;
    analyser.current?.close();
    analyser.current = null;
    if (tick.current !== null) {
      window.clearInterval(tick.current);
      tick.current = null;
    }
  }, []);

  const forgetUrl = useCallback((id: string) => {
    const url = urls.current.get(id);
    if (!url) return;
    URL.revokeObjectURL(url);
    urls.current.delete(id);
  }, []);

  /** Leaving mid-take must release the microphone, and ten takes leak where one did not. */
  useEffect(
    () => () => {
      release();
      urls.current.forEach((url) => URL.revokeObjectURL(url));
      urls.current.clear();
    },
    [release],
  );

  /** The sweep runs on the way in, as the one moment a student is not waiting on anything. */
  useEffect(() => {
    let live = true;
    void (async () => {
      await sweepOldTakes(Date.now(), factory);
      const kept = await listTakes(taskKey, factory);
      if (!live) return;
      setTakes(kept);
      setSelectedId(kept.length > 0 ? kept[kept.length - 1].id : null);
      chosen.current = kept.length > 0 ? kept[kept.length - 1].id : null;
      setLoaded(true);
    })();
    return () => {
      live = false;
    };
  }, [taskKey, factory]);

  const keep = useCallback(
    async (take: VoiceTake) => {
      setTakes((current) => {
        const next = [...current.filter((row) => row.id !== take.id), take].sort(
          (a, b) => a.createdAt - b.createdAt,
        );
        /**
         * The list the student sees is capped the same way the store is, and from the same end.
         * Without this the screen and the store would disagree after the eleventh take: one
         * showing eleven, the other holding ten.
         */
        if (next.length <= MAX_TAKES) return next;
        const expendable = next.find((row) => row.id !== chosen.current);
        if (!expendable) return next.slice(next.length - MAX_TAKES);
        forgetUrl(expendable.id);
        return next.filter((row) => row.id !== expendable.id);
      });
      setSelectedId(take.id);
      chosen.current = take.id;
      const result = await putTake(take, { keepId: take.id, factory });
      setMode(result);
    },
    [factory, forgetUrl],
  );

  const start = useCallback(async () => {
    if (state === 'unsupported') return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const media = openRecorder(stream);
      chunks.current = [];
      ticks.current = { total: 0, voiced: 0 };
      analyser.current = openAnalyser(stream);

      media.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      media.onstop = () => {
        const mimeType = media.mimeType || 'audio/webm';
        const blob = new Blob(chunks.current, { type: mimeType });
        const counted = ticks.current;
        void bytesOf(blob).then((audio) => {
          void keep({
            id: crypto.randomUUID(),
            taskKey,
            audio,
            mimeType,
            /**
             * Capped at the same ceiling the clock is. A tab that was asleep can report more
             * wall-clock time than the recorder ever encoded, and a take must never claim to be
             * longer than the recording it holds.
             */
            seconds: Math.min(
              MAX_SECONDS,
              Math.max(1, Math.round((Date.now() - startedAt.current) / 1000)),
            ),
            bytes: blob.size,
            /**
             * One when there was nothing to measure with. The share is a hint to the student, and
             * a hint that cannot be measured is not turned into an accusation.
             */
            voicedShare: counted.total === 0 ? 1 : counted.voiced / counted.total,
            createdAt: Date.now(),
          });
        });
        setState('idle');
        release();
      };

      recorder.current = media;
      startedAt.current = Date.now();
      setSeconds(0);
      setCapped(false);
      media.start();
      setState('recording');
      tick.current = window.setInterval(() => {
        const elapsed = Math.round((Date.now() - startedAt.current) / 1000);
        setSeconds(Math.min(MAX_SECONDS, elapsed));
        if (elapsed >= MAX_SECONDS && recorder.current?.state === 'recording') {
          setCapped(true);
          /** `onstop` keeps the take and releases the microphone, exactly as a manual stop does. */
          recorder.current.stop();
          return;
        }
        if (!analyser.current) return;
        ticks.current.total += 1;
        if (analyser.current.read()) ticks.current.voiced += 1;
      }, TICK_MS);
    } catch {
      /** Refusing the microphone is a choice, not a fault; it is reported as one. */
      setState('denied');
    }
  }, [keep, release, state, taskKey]);

  const stop = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  const select = useCallback((id: string) => {
    setSelectedId(id);
    chosen.current = id;
  }, []);

  const remove = useCallback(
    async (id: string) => {
      forgetUrl(id);
      setTakes((current) => current.filter((row) => row.id !== id));
      setSelectedId((current) => (current === id ? null : current));
      if (chosen.current === id) chosen.current = null;
      await deleteTake(id, factory);
    },
    [factory, forgetUrl],
  );

  const clearAll = useCallback(async () => {
    takes.forEach((take) => forgetUrl(take.id));
    setTakes([]);
    setSelectedId(null);
    chosen.current = null;
    await clearTask(taskKey, factory);
  }, [factory, forgetUrl, takes, taskKey]);

  const urlFor = useCallback((take: VoiceTake): string => {
    const known = urls.current.get(take.id);
    if (known) return known;
    const url = URL.createObjectURL(blobOf(take));
    urls.current.set(take.id, url);
    return url;
  }, []);

  return {
    state,
    seconds,
    capped,
    takes,
    mode,
    selectedId,
    selected: takes.find((take) => take.id === selectedId) ?? null,
    loaded,
    full: takes.length >= MAX_TAKES,
    start,
    stop,
    select,
    remove,
    clearAll,
    urlFor,
    tooShort: (take) => take.seconds < MIN_SECONDS,
    tooQuiet: (take) => take.voicedShare < QUIET_SHARE,
  };
};
