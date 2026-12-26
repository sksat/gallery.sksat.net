// Thumbnail URLs: `<base>/<preset><file>`, where the base is the admin's
// own /thumb route (src/routes/thumb), which asks the image Worker's
// AdminImage entrypoint (../../../workers/image) for the resized image.
//
// Without a thumbnail base the UI shows a placeholder tile, and so does a
// thumbnail (h240/h480) whose resize fails. Only the large presets
// (w1200…w3840, the edit page's photo and the full-screen viewer) come back
// as the photo's file itself when its resize fails (the Worker's
// X-Image-Fallback, e.g. once the monthly transformations are used up).

/**
 * Must match `PRESETS` in workers/image/src/request.ts exactly. The Worker
 * 404s anything else, and every distinct file+preset counts toward the
 * monthly transformation quota, so never add one here on its own.
 */
export const PRESETS = [
  "h240",
  "h480",
  "w1200",
  "w1920",
  "w2560",
  "w3840",
] as const;

export type PresetName = (typeof PRESETS)[number];

/**
 * The /thumb query parameter that asks for `file` itself, not the file its
 * photo shows (media-file.ts imageSource): camera pictures (Thumb's
 * `exact`), whose object may also be a photo's original.
 */
export const THUMB_EXACT = "exact";

/**
 * The /thumb query parameter that asks for one file of a photo (its
 * original, a retouched image or the display copy of one) as itself,
 * turned by that image's own rotation (0023, read by the route;
 * media-file.ts fileSource): the files card on the edit page.
 */
export const THUMB_FILE = "file";

/**
 * `<base>/<preset><file>`; `file` starts with "/" like media rows do. A
 * photo turned for display (`rotation`, 0022) adds `?r=<degrees>`: the
 * route turns it by the rotation it reads itself, and the parameter keeps
 * the browser's copy from before a turn (kept for an hour) from being
 * shown.
 */
export const imageUrl = (
  imageBase: string,
  file: string,
  preset: PresetName,
  rotation: number = 0,
): string =>
  `${imageBase}/${preset}${file.startsWith("/") ? "" : "/"}${file}${rotation ? `${file.includes("?") ? "&" : "?"}r=${rotation}` : ""}`;

/** `srcset` from (preset, descriptor) pairs, e.g. [["h240", "1x"]]. */
export const srcSet = (
  imageBase: string,
  file: string,
  candidates: readonly (readonly [PresetName, string])[],
  rotation: number = 0,
): string =>
  candidates
    .map(([preset, d]) => `${imageUrl(imageBase, file, preset, rotation)} ${d}`)
    .join(", ");

/**
 * Pixel size encoded in the file name, as VRChat names its screenshots
 * (`VRChat_2023-12-11_01-21-32.519_7680x4320.png`). Empty when absent.
 */
export const dimensionsFromFile = (
  file: string,
): { width: number; height: number } | Record<string, never> => {
  const match = /_(\d+)x(\d+)\.[A-Za-z]+$/.exec(file);
  if (!match) return {};
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? { width, height } : {};
};

/** dimensionsFromFile, turned by the photo's rotation (0022). */
export const shownDimensions = (
  file: string,
  rotation: number = 0,
): { width: number; height: number } | Record<string, never> => {
  const d = dimensionsFromFile(file);
  return "width" in d && (rotation === 90 || rotation === 270)
    ? { width: d.height, height: d.width }
    : d;
};

/** Upper-case extension for the placeholder tile ("PNG"); "" if none. */
export const fileExtension = (file: string): string => {
  const m = /\.([A-Za-z0-9]+)$/.exec(file);
  return m ? m[1].toUpperCase() : "";
};

/** List thumbnails are under 240 CSS px tall; 2x for high-density screens. */
export const LIST_CANDIDATES = [
  ["h240", "1x"],
  ["h480", "2x"],
] as const satisfies readonly (readonly [PresetName, string])[];

/** Edit page preview (at most ~768 CSS px wide), chosen by width. */
export const PREVIEW_CANDIDATES = [
  ["w1200", "1200w"],
  ["w1920", "1920w"],
] as const satisfies readonly (readonly [PresetName, string])[];
