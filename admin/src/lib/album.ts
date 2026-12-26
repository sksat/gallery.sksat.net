// Albums (migration 0024), pure part: what the forms send, the order after
// a move, and why photos are not shown (album.spec.ts). db-album.ts
// applies them to D1; shared/album/album.ts is what the public site shows.

import {
  notShownInAlbum,
  type AlbumVisibility,
  type NotShown,
} from "@shared/album/album";

export const ALBUM_LIMITS = { title: 200, description: 5000 };

export const validateAlbumTitle = (
  raw: string,
): { ok: true; value: string } | { ok: false; error: string } => {
  const title = raw.replace(/\s+/g, " ").trim();
  return title.length === 0 || title.length > ALBUM_LIMITS.title
    ? {
        ok: false,
        error: `タイトルは 1〜${ALBUM_LIMITS.title} 文字です`,
      }
    : { ok: true, value: title };
};

/** Line breaks kept; null when there is none. */
export const validateAlbumDescription = (
  raw: string,
): { ok: true; value: string | null } | { ok: false; error: string } => {
  const text = raw.replace(/\r\n?/g, "\n").trim();
  return text.length > ALBUM_LIMITS.description
    ? { ok: false, error: `説明は ${ALBUM_LIMITS.description} 文字までです` }
    : { ok: true, value: text === "" ? null : text };
};

/**
 * `order` with `moved` (kept in their order) before `before`, or at the
 * end (null). `before` may be one of the moved: then they gather there.
 */
export const moveBefore = (
  order: readonly number[],
  moved: readonly number[],
  before: number | null,
): number[] => {
  const picked = new Set(moved);
  const at = before === null ? order.length : order.indexOf(before);
  const end = at === -1 ? order.length : at;
  return [
    ...order.slice(0, end).filter((id) => !picked.has(id)),
    ...order.filter((id) => picked.has(id)),
    ...order.slice(end).filter((id) => !picked.has(id)),
  ];
};

/** Reasons of the photo's own (not that the album is private). */
export type PhotoNotShown = Exclude<NotShown, "album">;

export const NOT_SHOWN_LABELS: Record<PhotoNotShown, string> = {
  private: "非公開",
  unlisted: "限定公開",
  trashed: "ゴミ箱",
  uploading: "アップロード未完了",
};

const REASONS = ["private", "unlisted", "trashed", "uploading"] as const;

type PhotoState = {
  visibility: "private" | "unlisted" | "public";
  ready: boolean;
  trashed: boolean;
};

/** How many of an album's photos the public site shows, and why not. */
export type Shown = {
  shown: number;
  /** The photos' own reasons, each with its count. */
  notShown: { reason: PhotoNotShown; count: number }[];
};

/**
 * What the album shows at `visibility`. A private album shows nothing
 * whatever its photos: `notShown` has only what no album would show.
 */
export const albumShown = (
  visibility: AlbumVisibility,
  photos: readonly PhotoState[],
): Shown => {
  const counts = new Map<NotShown, number>();
  let shown = 0;
  for (const p of photos) {
    const why = notShownInAlbum(visibility, p);
    if (why === null) shown++;
    else counts.set(why, (counts.get(why) ?? 0) + 1);
  }
  return {
    shown,
    notShown: REASONS.flatMap((reason) => {
      const count = counts.get(reason);
      return count ? [{ reason, count }] : [];
    }),
  };
};

/**
 * Where a drag drops: the index in `rects` (tiles in reading order) the
 * dragged tile goes before, `rects.length` for the end. The tile under or
 * nearest the pointer on its row decides: before it on its left half,
 * after it on its right.
 */
export const dropIndex = (
  rects: readonly {
    left: number;
    top: number;
    right: number;
    bottom: number;
  }[],
  x: number,
  y: number,
): number => {
  if (rects.length === 0) return 0;
  let best = 0;
  let bestDistance = Infinity;
  rects.forEach((r, i) => {
    // A row off counts for more than any distance along the row.
    const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
    const distance = dy * 10_000 + dx;
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  const r = rects[best];
  return x > (r.left + r.right) / 2 ? best + 1 : best;
};

/**
 * Sent back by the browser to undo a change (db-album.ts undoAlbum). `at`:
 * the album's updated_at after the change. Where an undo would throw away
 * what was done since (in another tab), it does nothing if that moved on.
 */
export type AlbumUndo =
  /** Photos added: taken out again. */
  | { kind: "add"; albumId: number; ids: number[] }
  /** Photos taken out: back at their places. */
  | { kind: "remove"; albumId: number; rows: AlbumMediaRow[] }
  /** An album made (with its photos): gone again. */
  | { kind: "create"; albumId: number; at: string }
  /** An album deleted: back with its id, its URL and its photos. */
  | { kind: "delete"; album: AlbumSnapshot }
  /** Its order: the sort and every position before. */
  | {
      kind: "order";
      albumId: number;
      at: string;
      sort: "taken" | "manual";
      positions: [number, number | null][];
    }
  /** Its title, description, visibility or cover, and what they became. */
  | { kind: "edit"; albumId: number; before: AlbumEdit; after: AlbumEdit }
  /** An album made from a tag: gone, and the tag back on its photos. */
  | { kind: "from-tag"; albumId: number; at: string; tag: TagSnapshot };

export type AlbumMediaRow = {
  id: number;
  position: number | null;
  addedAt: string;
};

export type AlbumEdit = {
  title?: string;
  description?: string | null;
  visibility?: AlbumVisibility;
  coverId?: number | null;
};

export type AlbumSnapshot = {
  id: number;
  publicId: string;
  title: string;
  description: string | null;
  visibility: AlbumVisibility;
  sort: "taken" | "manual";
  coverId: number | null;
  replacedTag: string | null;
  createdAt: string;
  photos: AlbumMediaRow[];
};

export type TagSnapshot = {
  name: string;
  /** Whether it was public (a tag without a row is private). */
  public: boolean;
  /** Its row, when it was deleted. */
  row: { id: number; createdAt: string } | null;
  /** The photos it was taken off: id, and where in their tags it was. */
  photos: [number, number][];
};

/** What the toast says after アルバムに追加. */
export const albumAddedMessage = (
  title: string,
  added: number,
  created: boolean,
): string =>
  created
    ? `アルバム『${title}』を作り、${added} 枚を追加しました。`
    : `『${title}』に ${added} 枚を追加しました。`;
