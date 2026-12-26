// Albums (admin migration 0024), shared by the API Worker, which decides
// what the public site gets, and the admin, which says what that is.
import {
  formatDateKey,
  parseDateKey,
  takenDateKey,
  type DateKey,
} from "../calendar/calendar";
import { truncateTimestamp, type TakenLevel } from "../taken/truncate";

export type AlbumVisibility = "private" | "unlisted" | "public";
type PhotoVisibility = "private" | "unlisted" | "public";

/**
 * The visibilities of the photos an album shows, by its own: the one place
 * this is decided. An unlisted album is opened by its URL, like the
 * unlisted photos in it; a public one is found in the album list, so it
 * never shows them. A photo in the trash or whose upload has not completed
 * is never shown, whatever this says.
 *
 * The API Worker's kept answers follow this: a change here needs a new
 * ANSWER_RULES (workers/api/src/last-good.ts).
 */
export const ALBUM_SHOWS: Record<AlbumVisibility, readonly PhotoVisibility[]> =
  {
    private: [],
    unlisted: ["public", "unlisted"],
    public: ["public"],
  };

/** ALBUM_SHOWS as SQL, for an album row `a` and a photo row `m`. */
export const albumShowsSql = (a: string, m: string): string => {
  const terms = Object.entries(ALBUM_SHOWS).flatMap(([album, photos]) =>
    photos.length === 0
      ? []
      : [
          `(${a}.visibility = '${album}' AND ${m}.visibility IN (${photos
            .map((v) => `'${v}'`)
            .join(", ")}))`,
        ],
  );
  return `(${terms.join(" OR ")})`;
};

/**
 * Why the public site does not show a photo of an album: the photo itself,
 * or ("album") only that the album is private.
 */
export type NotShown =
  "uploading" | "trashed" | "private" | "unlisted" | "album";

/** Why an album (at `album`) does not show a photo, or null when it does. */
export const notShownInAlbum = (
  album: AlbumVisibility,
  photo: { visibility: PhotoVisibility; ready: boolean; trashed: boolean },
): NotShown | null => {
  if (photo.trashed) return "trashed";
  if (!photo.ready) return "uploading";
  if (ALBUM_SHOWS[album].includes(photo.visibility)) return null;
  if (photo.visibility === "private") return "private";
  return ALBUM_SHOWS[album].length === 0 ? "album" : "unlisted";
};

export type AlbumSort = "taken" | "manual";

/** What an album's order goes by. */
export type AlbumOrderRow = {
  /** media.id: the last tie-break. */
  id: number;
  timestamp: string | null;
  /** How much of its time is public (metadata level `taken_at`). */
  takenLevel: TakenLevel;
  position: number | null;
};

const instant = (ts: string | null): number | null => {
  const t = ts === null ? NaN : Date.parse(ts);
  return Number.isNaN(t) ? null : t;
};

/** Ascending, null last. */
const byNumber = (a: number | null, b: number | null): number =>
  a === null || b === null
    ? (a === null ? 1 : 0) - (b === null ? 1 : 0)
    : a - b;

/**
 * An album's photos in its order: by the time taken, oldest first, or by
 * the owner's positions (photos without one after the others, by time).
 *
 * The time is what the public site shows of it, so where a photo stands
 * does not give away a time that is hidden (it goes last) or cut down.
 * Photos shown with the same time (a day, say) keep their order within it.
 */
export const sortAlbum = <T extends AlbumOrderRow>(
  rows: readonly T[],
  sort: AlbumSort,
): T[] =>
  rows
    .map((row) => {
      const shown = instant(truncateTimestamp(row.timestamp, row.takenLevel));
      return {
        row,
        shown,
        exact: shown === null ? null : instant(row.timestamp),
      };
    })
    .sort(
      (a, b) =>
        (sort === "manual" ? byNumber(a.row.position, b.row.position) : 0) ||
        byNumber(a.shown, b.shown) ||
        byNumber(a.exact, b.exact) ||
        a.row.id - b.row.id,
    )
    .map((x) => x.row);

/**
 * The first and last dates of an album's photos, each as precise as it is
 * public ("2026-10-01", "2026-10" or "2026"); null when none is known.
 */
export const albumPeriod = (
  rows: readonly Pick<AlbumOrderRow, "timestamp" | "takenLevel">[],
): { first: DateKey | null; last: DateKey | null } => {
  let first: DateKey | null = null;
  let last: DateKey | null = null;
  for (const { timestamp, takenLevel } of rows) {
    if (takenLevel === "hidden") continue;
    const key = takenDateKey(
      truncateTimestamp(timestamp, takenLevel),
      takenLevel,
    );
    if (key === null) continue;
    // Keys order as text (see cameraFacts in the gallery's cameras.ts).
    if (first === null || key < first) first = key;
    if (last === null || key > last) last = key;
  }
  return { first, last };
};

/**
 * A period for display: "2026年10月1日〜5日", "2026年9月30日〜10月5日",
 * "2025年12月〜2026年1月"; one date when both are the same. Null when no
 * date is known.
 */
export const formatPeriod = (
  first: DateKey | null,
  last: DateKey | null,
): string | null => {
  if (first === null || last === null) return null;
  const from = formatDateKey(first);
  if (first === last) return from;
  const a = parseDateKey(first);
  const b = parseDateKey(last);
  if (!a || !b) return from;
  let to = formatDateKey(last);
  // Leave out of the end what it shares with the start, when both are as
  // precise.
  if (a.year === b.year && a.month !== undefined && b.month !== undefined) {
    const sameMonth = a.month === b.month;
    if (a.day !== undefined && b.day !== undefined && sameMonth) {
      to = `${b.day}日`;
    } else if ((a.day === undefined) === (b.day === undefined)) {
      to = to.slice(to.indexOf("年") + 1);
    }
  }
  return `${from}〜${to}`;
};
