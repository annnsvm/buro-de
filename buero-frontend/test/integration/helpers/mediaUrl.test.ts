import { afterEach, describe, expect, it, vi } from 'vitest';
import { mediaUrl } from '@/helpers/mediaUrl';

describe('mediaUrl', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('keeps the old address until the storage is configured', () => {
    vi.stubEnv('VITE_MEDIA_URL', '');
    expect(mediaUrl('film/a.mp4', 'https://old/a.mp4')).toBe('https://old/a.mp4');
  });

  it('switches to the storage, however the address was typed in', () => {
    for (const value of ['buro.b-cdn.net', 'https://buro.b-cdn.net', 'https://buro.b-cdn.net/']) {
      vi.stubEnv('VITE_MEDIA_URL', value);
      expect(mediaUrl('film/a.mp4', 'https://old/a.mp4')).toBe('https://buro.b-cdn.net/film/a.mp4');
    }
  });
});
