// Albums in D1 (migration 0024; db-album.spec.ts, on the real schema).
// Each write is one D1 batch with the content version bump, and returns
// what its undo needs (AlbumUndo, album.ts). Nothing here changes a photo
// itself.
//
// album_media's primary key (album_id, media_id) makes an album's photos
// one range; a photo's albums go by idx_album_media_media.

import {
  albumPeriod,
  sortAlbum,
  type AlbumSort,
  type AlbumVisibility,
} from "@shared/album/album";
import {
  albumShown,
  moveBefore,
  type AlbumEdit,
  type AlbumMediaRow,
  type AlbumSnapshot,
  type AlbumUndo,
  type Shown,
} from "./album";
import { commit, CONFLICT } from "./db-tag-rename";
import { contentVersionStatement } from "./last-good";
import { parseOverrides, siteDefaults, type MetadataLevels } from "./metadata";
import { generatePublicId } from "./public-id";
import type { MediaPlatform, MediaRow, Visibility } from "./types";

type AlbumRow = {
  id: number;
  public_id: string;
  title: string;
  description: string | null;
  visibility: AlbumVisibility;
  sort: AlbumSort;
  cover_media_id: number | null;
  replaced_tag: string | null;
  created_at: string;
};

type PhotoRow = {
  id: number;
  public_id: string;
  file: string;
  path: string;
  platform: MediaPlatform;
  visibility: Visibility;
  status: string;
  trashed_at: string | null;
  timestamp: string | null;
  metadata_visibility: string | null;
  rotation: number;
  kind: MediaRow["kind"];
  duration_ms: number | null;
  position: number | null;
};

/** A photo of an album, as its page lists it. */
export type AlbumPhoto = {
  id: number;
  file: string;
  path: string;
  platform: MediaPlatform;
  visibility: Visibility;
  ready: boolean;
  trashed: boolean;
  timestamp: string | null;
  rotation: number;
  kind: MediaRow["kind"];
  duration_ms: number | null;
};

type Cover = { file: string; platform: MediaPlatform; rotation: number };

/** One album of the admin's list. */
export type AlbumListItem = Shown & {
  id: number;
  title: string;
  visibility: AlbumVisibility;
  /** Every photo in it, but the ones in the trash. */
  count: number;
  first: string | null;
  last: string | null;
  cover: Cover | null;
};

/** One album to edit. */
export type AlbumDetail = AlbumListItem & {
  publicId: string;
  description: string | null;
  sort: AlbumSort;
  /** The chosen cover, or null (the first shown photo). */
  coverId: number | null;
  /** The photo the cover is now: chosen, or the first. */
  coverNow: number | null;
  photos: AlbumPhoto[];
};

const PHOTO_COLUMNS = `m.id, m.public_id, m.file, m.path, m.platform,
  m.visibility, m.status, m.trashed_at, m.timestamp, m.metadata_visibility,
  m.rotation, m.kind, m.duration_ms, am.position`;

const SITE_LEVELS = `SELECT value FROM setting WHERE key = 'metadata_visibility'`;

/** Every album's photos, for the list (two rows read per photo in one). */
export const ALBUM_LIST_PHOTOS_SQL = `SELECT am.album_id, ${PHOTO_COLUMNS}
  FROM album_media am CROSS JOIN media m ON m.id = am.media_id`;

/** One album's photos: a range of the primary key. */
export const ALBUM_PHOTOS_SQL = `${ALBUM_LIST_PHOTOS_SQL} WHERE am.album_id = ?1`;

const describeAlbum = (
  album: AlbumRow,
  rows: readonly PhotoRow[],
  defaults: MetadataLevels,
): AlbumDetail => {
  const ordered = sortAlbum(
    rows.map((r) => ({
      ...r,
      takenLevel:
        parseOverrides(r.metadata_visibility).taken_at ?? defaults.taken_at,
    })),
    album.sort,
  );
  const photos = ordered.map((r): AlbumPhoto => ({
    id: r.id,
    file: r.file,
    path: r.path,
    platform: r.platform,
    visibility: r.visibility,
    ready: r.status === "ready",
    trashed: r.trashed_at !== null,
    timestamp: r.timestamp,
    rotation: r.rotation,
    kind: r.kind,
    duration_ms: r.duration_ms,
  }));
  const live = ordered.filter(
    (r) => r.status === "ready" && r.trashed_at === null,
  );
  // As the public site picks it; a private album (nothing shown) as it
  // would be with every photo shown.
  const shows = (r: { visibility: Visibility }) =>
    album.visibility === "private" ||
    albumShown(album.visibility, [
      { visibility: r.visibility, ready: true, trashed: false },
    ]).shown === 1;
  const candidates = live.filter(shows);
  const cover =
    candidates.find((r) => r.id === album.cover_media_id) ??
    candidates[0] ??
    live[0];
  return {
    id: album.id,
    publicId: album.public_id,
    title: album.title,
    description: album.description,
    visibility: album.visibility,
    sort: album.sort,
    coverId: album.cover_media_id,
    coverNow: cover?.id ?? null,
    count: live.length,
    ...albumShown(album.visibility, photos),
    ...albumPeriod(live),
    cover: cover
      ? { file: cover.file, platform: cover.platform, rotation: cover.rotation }
      : null,
    photos,
  };
};

const levelsFrom = (res: D1Result<unknown>): MetadataLevels =>
  siteDefaults(
    ((res.results ?? [])[0] as { value: string } | undefined)?.value,
  );

/** Every album, the latest photos first. */
export const listAlbums = async (db: D1Database): Promise<AlbumListItem[]> => {
  const [site, albums, photos] = await db.batch<unknown>([
    db.prepare(SITE_LEVELS),
    db.prepare("SELECT * FROM album ORDER BY id DESC"),
    db.prepare(ALBUM_LIST_PHOTOS_SQL),
  ]);
  const defaults = levelsFrom(site);
  const byAlbum = new Map<number, PhotoRow[]>();
  for (const r of (photos.results ?? []) as (PhotoRow & {
    album_id: number;
  })[]) {
    const own = byAlbum.get(r.album_id);
    if (own) own.push(r);
    else byAlbum.set(r.album_id, [r]);
  }
  return ((albums.results ?? []) as AlbumRow[])
    .map((a) => {
      const { id, title, visibility, count, shown, notShown, ...d } =
        describeAlbum(a, byAlbum.get(a.id) ?? [], defaults);
      const { first, last, cover } = d;
      return {
        id,
        title,
        visibility,
        count,
        shown,
        notShown,
        first,
        last,
        cover,
      };
    })
    .sort((a, b) => (b.last ?? "").localeCompare(a.last ?? ""));
};

export const getAlbum = async (
  db: D1Database,
  id: number,
): Promise<AlbumDetail | null> => {
  const [site, albums, photos] = await db.batch<unknown>([
    db.prepare(SITE_LEVELS),
    db.prepare("SELECT * FROM album WHERE id = ?").bind(id),
    db.prepare(ALBUM_PHOTOS_SQL).bind(id),
  ]);
  const album = (albums.results ?? [])[0] as AlbumRow | undefined;
  return album
    ? describeAlbum(
        album,
        (photos.results ?? []) as PhotoRow[],
        levelsFrom(site),
      )
    : null;
};

/** An album to add photos to. */
export type AlbumChoice = {
  id: number;
  title: string;
  visibility: AlbumVisibility;
  /** Photos in it, those in the trash too. */
  count: number;
  cover: Cover | null;
  /** How many of the photos asked about are in it. */
  has: number;
};

/**
 * The albums the 「アルバムに追加」 dialog offers, the latest first. Not
 * through listAlbums: it opens often, so it reads the album_media keys
 * only, and one photo per album (the chosen cover, or any of its photos).
 */
export const ALBUM_CHOICES_SQL = `SELECT a.id, a.title, a.visibility,
    (SELECT COUNT(*) FROM album_media am WHERE am.album_id = a.id) AS count,
    m.file, m.platform, m.rotation
  FROM album a LEFT JOIN media m ON m.id = COALESCE(a.cover_media_id,
    (SELECT MIN(am.media_id) FROM album_media am WHERE am.album_id = a.id))
  ORDER BY a.updated_at DESC, a.id DESC`;

/** Which albums the photos ?1 (JSON ids) are in, by the photo's index. */
export const ALBUMS_OF_SQL = `SELECT am.album_id, COUNT(*) AS n
  FROM json_each(?1) j CROSS JOIN album_media am ON am.media_id = j.value
  GROUP BY am.album_id`;

export const listAlbumChoices = async (
  db: D1Database,
  ids: readonly number[],
): Promise<AlbumChoice[]> => {
  const [albums, has] = await db.batch<unknown>([
    db.prepare(ALBUM_CHOICES_SQL),
    db.prepare(ALBUMS_OF_SQL).bind(JSON.stringify(ids)),
  ]);
  const n = new Map(
    ((has.results ?? []) as { album_id: number; n: number }[]).map((r) => [
      r.album_id,
      r.n,
    ]),
  );
  return (
    (albums.results ?? []) as (Omit<AlbumChoice, "cover" | "has"> & {
      file: string | null;
      platform: MediaPlatform;
      rotation: number;
    })[]
  ).map(({ file, platform, rotation, ...a }) => ({
    ...a,
    cover: file === null ? null : { file, platform, rotation },
    has: n.get(a.id) ?? 0,
  }));
};

export type PhotoAlbum = {
  id: number;
  title: string;
  visibility: AlbumVisibility;
};

/** The albums a photo is in (its edit page). */
export const PHOTO_ALBUMS_SQL = `SELECT a.id, a.title, a.visibility
  FROM album_media am CROSS JOIN album a ON a.id = am.album_id
  WHERE am.media_id = ?1 ORDER BY a.title, a.id`;

export const listPhotoAlbums = async (
  db: D1Database,
  mediaId: number,
): Promise<PhotoAlbum[]> =>
  (await db.prepare(PHOTO_ALBUMS_SQL).bind(mediaId).all<PhotoAlbum>())
    .results ?? [];

const touch = (db: D1Database, albumId: number): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE album SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE id = ?`,
    )
    .bind(albumId);

/**
 * Put the photos `ids` (those there are) into the album ?2 picks; ones in
 * it already stay as they are. Returns the ids that were new. In an album
 * in the owner's order they go to the end (position NULL: by time taken,
 * after the placed ones).
 */
const addPhotos = (
  db: D1Database,
  ids: readonly number[],
  album: { id: number } | { publicId: string },
): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO album_media (album_id, media_id)
       SELECT a.id, m.id FROM json_each(?1) j
         CROSS JOIN media m ON m.id = j.value
         CROSS JOIN album a ON ${"id" in album ? "a.id" : "a.public_id"} = ?2
       WHERE true
       ON CONFLICT DO NOTHING RETURNING media_id, added_at`,
    )
    .bind(JSON.stringify(ids), "id" in album ? album.id : album.publicId);

const addedRows = (res: D1Result<unknown>) =>
  (res.results ?? []) as { media_id: number; added_at: string }[];

/** A new album, with these photos; `added` is how many. */
export const createAlbum = async (
  db: D1Database,
  input: {
    title: string;
    visibility?: AlbumVisibility;
    ids?: readonly number[];
  },
  publicId = generatePublicId(),
): Promise<{ id: number; added: number; undo: AlbumUndo }> => {
  const [, added, row] = await db.batch<unknown>([
    db
      .prepare(
        "INSERT INTO album (public_id, title, visibility) VALUES (?1, ?2, ?3)",
      )
      .bind(publicId, input.title, input.visibility ?? "private"),
    addPhotos(db, input.ids ?? [], { publicId }),
    db
      .prepare("SELECT id, updated_at AS at FROM album WHERE public_id = ?")
      .bind(publicId),
    contentVersionStatement(db),
  ]);
  const { id, at } = (row.results ?? [])[0] as { id: number; at: string };
  return {
    id,
    added: addedRows(added).length,
    undo: { kind: "create", albumId: id, at },
  };
};

type AddUndo = Extract<AlbumUndo, { kind: "add" }>;

/** `undo.ids` are the photos that were new; null when there is no such album. */
export const addToAlbum = async (
  db: D1Database,
  albumId: number,
  ids: readonly number[],
): Promise<{ title: string; undo: AddUndo } | null> => {
  const [album, added] = await db.batch<unknown>([
    db.prepare("SELECT title FROM album WHERE id = ?").bind(albumId),
    addPhotos(db, ids, { id: albumId }),
    touch(db, albumId),
    contentVersionStatement(db),
  ]);
  const row = (album.results ?? [])[0] as { title: string } | undefined;
  if (!row) return null;
  const rows = addedRows(added);
  return {
    title: row.title,
    undo: {
      kind: "add",
      albumId,
      ids: rows.map((r) => r.media_id),
      // One statement: the same for all of them.
      at: rows[0]?.added_at ?? "",
    },
  };
};

/** Take photos out of an album; the photos themselves stay. */
export const removeFromAlbum = async (
  db: D1Database,
  albumId: number,
  ids: readonly number[],
): Promise<AlbumMediaRow[]> => {
  const [removed] = await db.batch<unknown>([
    db
      .prepare(
        `DELETE FROM album_media WHERE album_id = ?1
           AND media_id IN (SELECT value FROM json_each(?2))
         RETURNING media_id AS id, position, added_at AS addedAt`,
      )
      .bind(albumId, JSON.stringify(ids)),
    touch(db, albumId),
    contentVersionStatement(db),
  ]);
  return (removed.results ?? []) as AlbumMediaRow[];
};

const putBack = (
  db: D1Database,
  albumId: number,
  rows: readonly AlbumMediaRow[],
): D1PreparedStatement =>
  // (A photo deleted for good meanwhile is left out.)
  db
    .prepare(
      `INSERT INTO album_media (album_id, media_id, position, added_at)
       SELECT ?1, m.id, json_extract(j.value, '$[1]'), json_extract(j.value, '$[2]')
       FROM json_each(?2) j
         CROSS JOIN media m ON m.id = json_extract(j.value, '$[0]')
       WHERE EXISTS (SELECT 1 FROM album WHERE id = ?1)
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      albumId,
      JSON.stringify(rows.map((r) => [r.id, r.position, r.addedAt])),
    );

const EDIT_COLUMNS = {
  title: "title",
  description: "description",
  visibility: "visibility",
  coverId: "cover_media_id",
} as const;

const EDIT_KEYS = Object.keys(EDIT_COLUMNS) as (keyof AlbumEdit)[];

/** Change an album's own fields; null when there is no such album. */
export const editAlbum = async (
  db: D1Database,
  albumId: number,
  edit: AlbumEdit,
): Promise<Extract<AlbumUndo, { kind: "edit" }> | null> => {
  const row = await db
    .prepare("SELECT * FROM album WHERE id = ?")
    .bind(albumId)
    .first<AlbumRow>();
  if (!row) return null;
  const keys = EDIT_KEYS.filter(
    (k) => edit[k] !== undefined && edit[k] !== row[EDIT_COLUMNS[k]],
  );
  if (keys.length > 0) {
    await db.batch([
      db
        .prepare(
          `UPDATE album SET ${keys.map((k) => `${EDIT_COLUMNS[k]} = ?`).join(", ")},
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        )
        .bind(...keys.map((k) => edit[k] ?? null), albumId),
      contentVersionStatement(db),
    ]);
  }
  return {
    kind: "edit",
    albumId,
    before: Object.fromEntries(keys.map((k) => [k, row[EDIT_COLUMNS[k]]])),
    after: Object.fromEntries(keys.map((k) => [k, edit[k]])),
  };
};

/**
 * The photos' places (?2: [id, position] pairs, JSON), each found by the
 * primary key. An upsert, as an UPDATE … FROM the list reads the whole
 * list again for each photo; one taken out of the album since stays out.
 */
export const SET_POSITIONS_SQL = `INSERT INTO album_media (album_id, media_id, position)
  SELECT am.album_id, am.media_id, json_extract(j.value, '$[1]')
  FROM json_each(?2) j CROSS JOIN album_media am
    ON am.album_id = ?1 AND am.media_id = json_extract(j.value, '$[0]')
  WHERE true
  ON CONFLICT (album_id, media_id) DO UPDATE SET position = excluded.position`;

const setPositions = (
  db: D1Database,
  albumId: number,
  positions: readonly (readonly [number, number | null])[],
): D1PreparedStatement =>
  db.prepare(SET_POSITIONS_SQL).bind(albumId, JSON.stringify(positions));

const setSort = (
  db: D1Database,
  albumId: number,
  sort: AlbumSort,
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE album SET sort = ?2,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1`,
    )
    .bind(albumId, sort);

const updatedAt = async (db: D1Database, albumId: number): Promise<string> =>
  (
    await db
      .prepare("SELECT updated_at AS at FROM album WHERE id = ?")
      .bind(albumId)
      .first<{ at: string }>()
  )?.at ?? "";

type OrderUndo = Extract<AlbumUndo, { kind: "order" }>;

/**
 * Move photos before another (null: to the end), which makes the order the
 * owner's own. Writes only the positions that change.
 */
export const moveInAlbum = async (
  db: D1Database,
  albumId: number,
  ids: readonly number[],
  before: number | null,
): Promise<OrderUndo | null> => {
  const album = await getAlbum(db, albumId);
  if (!album) return null;
  const rows =
    (
      await db
        .prepare(
          "SELECT media_id, position FROM album_media WHERE album_id = ?",
        )
        .bind(albumId)
        .all<{ media_id: number; position: number | null }>()
    ).results ?? [];
  const was = new Map(rows.map((r) => [r.media_id, r.position]));
  const order = moveBefore(
    album.photos.map((p) => p.id),
    ids,
    before,
  );
  const changes = order.flatMap((id, i): [number, number][] =>
    was.get(id) === i ? [] : [[id, i]],
  );
  if (changes.length > 0 || album.sort !== "manual") {
    await db.batch([
      setPositions(db, albumId, changes),
      setSort(db, albumId, "manual"),
      contentVersionStatement(db),
    ]);
  }
  return {
    kind: "order",
    albumId,
    at: await updatedAt(db, albumId),
    sort: album.sort,
    positions: changes.map(([id]) => [id, was.get(id) ?? null]),
  };
};

/** Back to the order of the time taken. */
export const sortAlbumByTaken = async (
  db: D1Database,
  albumId: number,
): Promise<OrderUndo> => {
  const row = await db
    .prepare("SELECT sort FROM album WHERE id = ?")
    .bind(albumId)
    .first<{ sort: AlbumSort }>();
  await db.batch([setSort(db, albumId, "taken"), contentVersionStatement(db)]);
  return {
    kind: "order",
    albumId,
    at: await updatedAt(db, albumId),
    sort: row?.sort ?? "taken",
    positions: [],
  };
};

/** Delete an album (its photos stay); all of it, for the undo. */
export const deleteAlbum = async (
  db: D1Database,
  albumId: number,
): Promise<AlbumSnapshot | null> => {
  const [albums, photos] = await db.batch<unknown>([
    db.prepare("SELECT * FROM album WHERE id = ?").bind(albumId),
    db
      .prepare(
        `SELECT media_id AS id, position, added_at AS addedAt
         FROM album_media WHERE album_id = ?`,
      )
      .bind(albumId),
    db.prepare("DELETE FROM album WHERE id = ?").bind(albumId),
    contentVersionStatement(db),
  ]);
  const a = (albums.results ?? [])[0] as AlbumRow | undefined;
  return a
    ? {
        id: a.id,
        publicId: a.public_id,
        title: a.title,
        description: a.description,
        visibility: a.visibility,
        sort: a.sort,
        coverId: a.cover_media_id,
        replacedTag: a.replaced_tag,
        createdAt: a.created_at,
        photos: (photos.results ?? []) as AlbumMediaRow[],
      }
    : null;
};

const restoreAlbum = (
  db: D1Database,
  a: AlbumSnapshot,
): D1PreparedStatement[] => [
  db
    .prepare(
      `INSERT INTO album (id, public_id, title, description, visibility, sort,
         cover_media_id, replaced_tag, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6,
         (SELECT id FROM media WHERE id = ?7), ?8, ?9)`,
    )
    .bind(
      a.id,
      a.publicId,
      a.title,
      a.description,
      a.visibility,
      a.sort,
      a.coverId,
      a.replacedTag,
      a.createdAt,
    ),
  putBack(db, a.id, a.photos),
];

/** Fails the batch (`commit`) where `condition` does not hold. */
const must = (
  db: D1Database,
  condition: string,
  ...args: unknown[]
): D1PreparedStatement =>
  db
    .prepare(`SELECT json(CASE WHEN ${condition} THEN '0' ELSE '!' END) AS ok`)
    .bind(...args);

/** The album is as the change being undone left it. */
const untouched = (db: D1Database, u: { albumId: number; at: string }) =>
  must(
    db,
    "EXISTS (SELECT 1 FROM album WHERE id = ?1 AND updated_at = ?2)",
    u.albumId,
    u.at,
  );

/** Undo a change (what it returned), in one batch. */
export const undoAlbum = async (
  db: D1Database,
  u: AlbumUndo,
): Promise<{ ok: true } | { ok: false; error: string }> => {
  if (u.kind === "edit") {
    const row = await db
      .prepare("SELECT * FROM album WHERE id = ?")
      .bind(u.albumId)
      .first<AlbumRow>();
    if (!row) return { ok: false, error: "アルバムがありません" };
    // A field changed again since keeps the later value.
    const keys = EDIT_KEYS.filter(
      (k) => k in u.before && row[EDIT_COLUMNS[k]] === u.after[k],
    );
    if (keys.length === 0) return { ok: false, error: CONFLICT.error };
    await editAlbum(
      db,
      u.albumId,
      Object.fromEntries(keys.map((k) => [k, u.before[k]])),
    );
    return { ok: true };
  }
  const stmts: D1PreparedStatement[] = [];
  const drop = (id: number) =>
    db.prepare("DELETE FROM album WHERE id = ?").bind(id);
  switch (u.kind) {
    case "add":
      stmts.push(
        // Not one taken out and added again since.
        db
          .prepare(
            `DELETE FROM album_media WHERE album_id = ?1 AND added_at = ?3
               AND media_id IN (SELECT value FROM json_each(?2))`,
          )
          .bind(u.albumId, JSON.stringify(u.ids), u.at),
        touch(db, u.albumId),
      );
      break;
    case "create":
      stmts.push(untouched(db, u), drop(u.albumId));
      break;
    case "remove":
      stmts.push(putBack(db, u.albumId, u.rows));
      break;
    case "delete":
      stmts.push(...restoreAlbum(db, u.album));
      break;
    case "order":
      stmts.push(
        untouched(db, u),
        setPositions(db, u.albumId, u.positions),
        setSort(db, u.albumId, u.sort),
      );
      break;
  }
  stmts.push(contentVersionStatement(db));
  return (await commit(db, stmts))
    ? { ok: true }
    : { ok: false, error: CONFLICT.error };
};
