/** Public address of our file storage on Bunny, e.g. https://buro.b-cdn.net */
const base = () => (import.meta.env.VITE_MEDIA_URL ?? '').trim().replace(/\/+$/, '');

/**
 * The film's address on Bunny, or the old one while VITE_MEDIA_URL is not set.
 * So the code can go live before the storage is ready, and the setting alone does the switch.
 */
export const mediaUrl = (path: string, fallback: string): string => {
  const origin = base();
  if (!origin) return fallback;
  return `${/^https?:\/\//i.test(origin) ? origin : `https://${origin}`}/${path}`;
};
