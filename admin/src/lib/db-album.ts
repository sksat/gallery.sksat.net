// Albums in D1 (migration 0024; db-album.spec.ts, on the real schema).
// Each write is one D1 batch with the content version bump, and returns
// what its undo needs (AlbumUndo, album.ts). Nothing here changes a photo
// itself, but albumFromTag, which takes the tag off its photos.
//
// album_media's primary key (album_id, media_id) makes an album's photos
// one range; a photo's albums go by idx_album_media_media.

import {
  albumPeriod,
  sortAlbum,
  type AlbumSort,
  type AlbumVisibility,
} from "@shared/album/album";
import { ownTagChoice, parseTagVisibility } from "@shared/tag-field/tag-field";
import {
  albumShown,
  moveBefore,
  type AlbumEdit,
  type AlbumMediaRow,
  type AlbumSnapshot,
  type AlbumUndo,
  type Shown,
  type TagSnapshot,
} from "./album";
import { changed, commit, CONFLICT, setTags } from "./db-tag-rename";
import { contentVersionStatement } from "./last-good";
import { parseOverrides, siteDefaults, type MetadataLevels } from "./metadata";
import { generatePublicId } from "./public-id";
import { parseTagList } from "./tag-rename";
import { LIVE_PHOTO, type MediaPlatform, type Visibility } from "./types";
import { UPLOAD_RULES_KEY } from "./upload-rules";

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
  m.rotation, am.position`;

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
       ON CONFLICT DO NOTHING RETURNING media_id`,
    )
    .bind(JSON.stringify(ids), "id" in album ? album.id : album.publicId);

const mediaIds = (res: D1Result<unknown>): number[] =>
  ((res.results ?? []) as { media_id: number }[]).map((r) => r.media_id);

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
    added: mediaIds(added).length,
    undo: { kind: "create", albumId: id, at },
  };
};

/** Null when there is no such album. */
export const addToAlbum = async (
  db: D1Database,
  albumId: number,
  ids: readonly number[],
): Promise<{ title: string; added: number[] } | null> => {
  const [album, added] = await db.batch<unknown>([
    db.prepare("SELECT title FROM album WHERE id = ?").bind(albumId),
    addPhotos(db, ids, { id: albumId }),
    touch(db, albumId),
    contentVersionStatement(db),
  ]);
  const row = (album.results ?? [])[0] as { title: string } | undefined;
  return row ? { title: row.title, added: mediaIds(added) } : null;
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

// ---- An album from a tag ----

/** Photos with the tag of their own, in the trash or uploading too. */
export const TAGGED_SQL = `SELECT id, tags, tag_visibility, visibility,
    ${LIVE_PHOTO} AS live FROM media
  WHERE json_valid(tags) AND EXISTS (
    SELECT 1 FROM json_each(media.tags) j
    WHERE j.type = 'text' AND j.value = ?1)`;

/** Photos that have it only because their camera passes it on (0011). */
export const PASSED_ON_SQL = `SELECT m.id, m.tags, m.tag_visibility,
    m.visibility, (m.status = 'ready' AND m.trashed_at IS NULL) AS live
  FROM camera_tag ct CROSS JOIN media m ON m.camera_id = ct.camera_id
  WHERE ct.tag = ?1 AND ct.propagate = 1`;

/** Why a tag stays on its photos when an album is made from it. */
export type TagKept = "fields" | "camera";

/** What making an album from a tag will do, for the dialog to say. */
export type TagAlbumPlan = {
  tag: string;
  /** The album's visibility: the tag's (public, or private). */
  visibility: "private" | "public";
  /** Photos that go into the album. */
  count: number;
  /** Photos that hide the tag: left out, and they keep it. */
  hidden: number;
  /** The tag has fields, or a camera has it: it stays everywhere. */
  kept: TagKept | null;
  /** How many upload rules give photos this tag. */
  rules: number;
};

type Tagged = {
  id: number;
  tags: string;
  tag_visibility: string | null;
  visibility: Visibility;
  live: number;
};

const readTag = async (db: D1Database, tag: string) => {
  const [rows, cameras, rules, own, passed] = await db.batch<unknown>([
    db
      .prepare(
        `SELECT id, public, created_at,
           (SELECT COUNT(*) FROM tag_field f WHERE f.tag_id = tag.id) AS fields
         FROM tag WHERE name = ?`,
      )
      .bind(tag),
    db.prepare("SELECT camera_id FROM camera_tag WHERE tag = ?").bind(tag),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM setting s, json_each(s.value) r
         WHERE s.key = ?1 AND EXISTS (
           SELECT 1 FROM json_each(r.value, '$.actions.tags') t
           WHERE t.value = ?2)`,
      )
      .bind(UPLOAD_RULES_KEY, tag),
    db.prepare(TAGGED_SQL).bind(tag),
    db.prepare(PASSED_ON_SQL).bind(tag),
  ]);
  const row = (rows.results ?? [])[0] as
    | { id: number; public: number; created_at: string; fields: number }
    | undefined;
  const tagged = (own.results ?? []) as Tagged[];
  const ids = new Set(tagged.map((t) => t.id));
  const all = [
    ...tagged,
    ...((passed.results ?? []) as Tagged[]).filter((t) => !ids.has(t.id)),
  ];
  // A photo that hides the tag must not be tied to it by the album's
  // title. (Read as the API Worker reads it.)
  const hides = (t: Tagged) =>
    ownTagChoice(parseTagVisibility(t.tag_visibility), tag) === "hidden";
  const kept: TagKept | null =
    (row?.fields ?? 0) > 0
      ? "fields"
      : (cameras.results ?? []).length > 0
        ? "camera"
        : null;
  return {
    row,
    own: tagged,
    members: all.filter((t) => !hides(t)),
    hidden: all.filter(hides),
    kept,
    rules: ((rules.results ?? [])[0] as { n: number } | undefined)?.n ?? 0,
  };
};

export const planTagAlbum = async (
  db: D1Database,
  tag: string,
): Promise<TagAlbumPlan> => {
  const t = await readTag(db, tag);
  const live = (list: Tagged[]) => list.filter((p) => p.live === 1).length;
  return {
    tag,
    visibility: t.row?.public === 1 ? "public" : "private",
    count: live(t.members),
    hidden: live(t.hidden),
    kept: t.kept,
    rules: t.rules,
  };
};

type FromTagUndo = Extract<AlbumUndo, { kind: "from-tag" }>;

/**
 * Make an album of a tag's photos, named after it and as public as it is,
 * and take the tag off them:
 * - photos in the trash or not finished go in too (not shown), so they are
 *   right when they come back;
 * - a photo that hides the tag (0021) is left out and keeps the tag, and
 *   with it the tag's row;
 * - a tag with fields (0010) or on a camera (0011) stays everywhere: its
 *   photos' values, and the photos of that camera to come, depend on it;
 * - links to `/?tag=<tag>` follow the album (replaced_tag) when the tag
 *   went away and the public site showed it.
 */
export const albumFromTag = async (
  db: D1Database,
  tag: string,
  publicId = generatePublicId(),
): Promise<
  | { ok: true; id: number; added: number; undo: FromTagUndo }
  | { ok: false; error: string }
> => {
  const t = await readTag(db, tag);
  if (t.members.length === 0) {
    return { ok: false, error: `『${tag}』の写真がありません` };
  }
  const isPublic = t.row?.public === 1;
  const members = new Set(t.members.map((m) => m.id));
  const off = t.kept
    ? []
    : t.own.flatMap((p) => {
        const tags = parseTagList(p.tags);
        const at = tags?.indexOf(tag) ?? -1;
        return tags && at >= 0 && members.has(p.id) ? [{ p, tags, at }] : [];
      });
  const dropRow = t.kept === null && t.hidden.length === 0 && t.row;
  const wasShown =
    isPublic &&
    t.kept === null &&
    t.members.some((m) => m.live === 1 && m.visibility === "public");

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO album (public_id, title, visibility, replaced_tag)
         VALUES (?1, ?2, ?3, ?4)`,
      )
      .bind(
        publicId,
        tag,
        isPublic ? "public" : "private",
        wasShown ? tag : null,
      ),
    addPhotos(db, [...members], { publicId }),
  ];
  if (off.length > 0) {
    stmts.push(
      setTags(
        db,
        off.map(
          ({ p, tags }) =>
            [
              p.id,
              p.tags,
              JSON.stringify(tags.filter((x) => x !== tag)),
              p.tag_visibility,
              p.tag_visibility,
            ] as const,
        ),
      ),
      changed(db, off.length),
    );
  }
  if (dropRow) {
    stmts.push(
      // Not if it got a field or a camera since it was read.
      db
        .prepare(
          `DELETE FROM tag WHERE id = ?1
             AND NOT EXISTS (SELECT 1 FROM tag_field WHERE tag_id = ?1)
             AND NOT EXISTS (SELECT 1 FROM camera_tag WHERE tag = ?2)`,
        )
        .bind(dropRow.id, tag),
      changed(db, 1),
    );
  }
  stmts.push(contentVersionStatement(db));
  if (!(await commit(db, stmts))) return { ok: false, error: CONFLICT.error };
  const album = await db
    .prepare("SELECT id, updated_at AS at FROM album WHERE public_id = ?")
    .bind(publicId)
    .first<{ id: number; at: string }>();
  if (!album) return { ok: false, error: CONFLICT.error };
  return {
    ok: true,
    id: album.id,
    added: t.members.filter((m) => m.live === 1).length,
    undo: {
      kind: "from-tag",
      albumId: album.id,
      at: album.at,
      tag: {
        name: tag,
        public: isPublic,
        row: dropRow
          ? {
              id: dropRow.id,
              createdAt: dropRow.created_at,
            }
          : null,
        photos: off.map(({ p, at }) => [p.id, at]),
      },
    },
  };
};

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

/**
 * The tag back on the photos it was taken off, and its row. Not when the
 * tag was made again, or changed, to be public where it was private (or the
 * other way): the undo must not publish what was not.
 */
const restoreTag = async (
  db: D1Database,
  t: TagSnapshot,
): Promise<D1PreparedStatement[]> => {
  const stmts: D1PreparedStatement[] = [
    must(
      db,
      "NOT EXISTS (SELECT 1 FROM tag WHERE name = ?1 AND public <> ?2)",
      t.name,
      t.public ? 1 : 0,
    ),
  ];
  if (t.row) {
    stmts.push(
      // (Made again meanwhile: that one stays.)
      db
        .prepare(
          `INSERT INTO tag (id, name, public, created_at) VALUES (?1, ?2, ?3, ?4)
           ON CONFLICT DO NOTHING`,
        )
        .bind(t.row.id, t.name, t.public ? 1 : 0, t.row.createdAt),
    );
  }
  if (t.photos.length === 0) return stmts;
  const at = new Map(t.photos);
  const now =
    (
      await db
        .prepare(
          `SELECT id, tags, tag_visibility FROM media
           WHERE id IN (SELECT value FROM json_each(?))`,
        )
        .bind(JSON.stringify([...at.keys()]))
        .all<{ id: number; tags: string; tag_visibility: string | null }>()
    ).results ?? [];
  const rows = now.flatMap((r) => {
    const tags = parseTagList(r.tags);
    if (!tags || tags.includes(t.name)) return [];
    const next = [...tags];
    next.splice(Math.min(at.get(r.id) ?? next.length, next.length), 0, t.name);
    return [
      [
        r.id,
        r.tags,
        JSON.stringify(next),
        r.tag_visibility,
        r.tag_visibility,
      ] as const,
    ];
  });
  if (rows.length > 0) stmts.push(setTags(db, rows), changed(db, rows.length));
  return stmts;
};

/** Undo a change (what it returned), in one batch. */
export const undoAlbum = async (
  db: D1Database,
  u: AlbumUndo,
): Promise<{ ok: true } | { ok: false; error: string }> => {
  if (u.kind === "add") {
    await removeFromAlbum(db, u.albumId, u.ids);
    return { ok: true };
  }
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
    case "from-tag":
      stmts.push(
        untouched(db, u),
        ...(await restoreTag(db, u.tag)),
        drop(u.albumId),
      );
      break;
  }
  stmts.push(contentVersionStatement(db));
  return (await commit(db, stmts))
    ? { ok: true }
    : { ok: false, error: CONFLICT.error };
};
