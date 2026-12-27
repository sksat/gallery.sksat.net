// A photo's time cut down to a level (metadata_visibility `taken_at` and
// `digitized_at`): the API Worker applies it to what it returns, and the
// admin orders an album's photos by the same value, so both show the same
// order.
import type { Precision } from "../calendar/calendar";

export type TakenLevel = Precision | "hidden";

const TS_RE =
  /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)$/;

/**
 * The time a photo was taken at a level: cut down in the photo's own
 * offset (a JST photo stays on its JST date), keeping the offset, so it
 * is still an ISO timestamp. "second" is the value as recorded. Null when
 * hidden, or when the value cannot be read for a coarser level.
 */
export const truncateTimestamp = (
  ts: string | null,
  level: TakenLevel,
): string | null => {
  if (ts === null || level === "hidden") return null;
  if (level === "second") return ts;
  const m = TS_RE.exec(ts);
  if (!m) return null;
  const [, y, mo, d, h, mi, , off] = m;
  switch (level) {
    case "minute":
      return `${y}-${mo}-${d}T${h}:${mi}:00${off}`;
    case "date":
      return `${y}-${mo}-${d}T00:00:00${off}`;
    case "month":
      return `${y}-${mo}-01T00:00:00${off}`;
    case "year":
      return `${y}-01-01T00:00:00${off}`;
  }
};
