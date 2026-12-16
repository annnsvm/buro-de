import { BadRequestException } from '@nestjs/common';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import { memoryStorage } from 'multer';
import { PRACTICE_AUDIO_MIME_TYPES } from '../exercises/multer-practice-audio.config';

/**
 * What a student may send as a spoken answer.
 *
 * A file of its own rather than a change to the practice-audio options, whose fifteen megabytes
 * a listening task needs. Here the same number would be a standing invitation: transcription is
 * billed by the second of audio, silence included, so the size of what arrives is the price of
 * the call.
 */

/**
 * A megabyte and a half, which is the cost ceiling for one transcription.
 *
 * At the bitrates `MediaRecorder` produces for speech this is on the order of three minutes -
 * far more than any A2 answer needs, and about one and a half cents of transcription at the
 * published twenty cents an hour. The limit is enforced by multer, before the handler runs, so a
 * recording over it never reaches code that could pay for it.
 */
export const VOICE_MAX_BYTES = Number(process.env.VOICE_MAX_BYTES ?? 1_572_864);

/**
 * Below this there is nothing to transcribe.
 *
 * Twice the floor the practice recorder uses, because this one is not a courtesy: the provider
 * refuses anything under a tenth of a second anyway, and a click of the microphone is cheaper to
 * turn away here than to send.
 */
export const VOICE_MIN_BYTES = Number(process.env.VOICE_MIN_BYTES ?? 2048);

/** The same formats a browser will record and play. Kept in step with the practice recorder. */
export const voiceAnswerMulterOptions: MulterOptions = {
  storage: memoryStorage(),
  limits: { fileSize: VOICE_MAX_BYTES },
  fileFilter: (
    _req: Express.Request,
    file: Express.Multer.File,
    callback: (error: Error | null, acceptFile: boolean) => void,
  ) => {
    const allowed = PRACTICE_AUDIO_MIME_TYPES as readonly string[];
    if (!allowed.includes(file.mimetype)) {
      callback(
        new BadRequestException(
          'Непідтримуваний формат запису. Спробуйте інший браузер.',
        ),
        false,
      );
      return;
    }
    callback(null, true);
  },
};
