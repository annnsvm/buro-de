/**
 * One rule for where a Cloudinary file lives on Bunny.
 *
 * The copy script and the running server both use it: the script to decide where a file goes,
 * the server to decide which address to answer with. Two versions of this rule would be a
 * broken picture waiting for the first difference between them.
 *
 *   .../cp84c1oz/image/upload/v1795589417/courses/<id>.png  -> image/courses/<id>.webp
 *   .../cp84c1oz/video/upload/v1795589417/practice/a/b.mp3  -> video/practice/a/b.mp3
 */
const CLOUDINARY_URL =
  /https?:\/\/res\.cloudinary\.com\/([^/\s"'<>]+)\/(image|video|raw)\/upload\/(?:v\d+\/)?([^\s"'<>?#)]+)/g;

/** A first segment such as `q_auto,w_800` is a transformation, not a folder. */
const TRANSFORMATION = /^(?:[a-z]{1,3}_[^/]*)(?:,[a-z]{1,3}_[^/]*)*\//;

/**
 * Covers are the only files stored in another format. Cloudinary shrank them on every request,
 * Bunny serves what it was given, and the originals are PNGs of over a megabyte each.
 */
const COVER = /^courses\/([^/]+)\.(?:png|jpe?g|webp)$/i;

export const coverPath = (name: string): string => `image/courses/${name}.webp`;

/** The path on Bunny, or null when this is not a plain address from our own Cloudinary cloud. */
const pathFrom = (
  cloudName: string,
  cloud: string,
  type: string,
  rest: string,
): string | null => {
  if (cloud !== cloudName || TRANSFORMATION.test(rest)) return null;
  const cover = type === "image" ? rest.match(COVER) : null;
  return cover ? coverPath(cover[1]) : `${type}/${rest}`;
};

export const mediaPathFor = (url: string, cloudName: string): string | null => {
  const match = [...url.matchAll(CLOUDINARY_URL)][0];
  if (!match || match[0] !== url) return null;
  return pathFrom(cloudName, match[1], match[2], match[3]);
};

/** Points every Cloudinary address inside a text at the Bunny copy. Other text is untouched. */
export const rewriteMediaUrls = (
  text: string,
  cloudName: string,
  cdnUrl: string,
): string => {
  if (!text.includes("res.cloudinary.com")) return text;
  return text.replace(
    CLOUDINARY_URL,
    (whole: string, cloud: string, type: string, rest: string) => {
      const path = pathFrom(cloudName, cloud, type, rest);
      return path ? `${cdnUrl}/${path}` : whole;
    },
  );
};

/** For Express's `json replacer`: corrects the addresses in every JSON answer. */
export const mediaUrlReplacer =
  (cloudName: string, cdnUrl: string) =>
  (_key: string, value: unknown): unknown =>
    typeof value === "string"
      ? rewriteMediaUrls(value, cloudName, cdnUrl)
      : value;
