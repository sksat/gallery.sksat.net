/**
 * Albums (admin migration 0024) as the public API gives them. Which of an
 * album's photos are shown is ALBUM_SHOWS (shared/album/album.ts), applied
 * in SQL together with READY; what is shown of each photo is projectPhoto,
 * as everywhere. The count, the cover, the period and the order come from
 * the shown photos only.
 *
 * An album with nothing to show is not there at all (as a camera with no
 * public photo): its title was perhaps never meant to be seen yet. A
 * private one, an empty one and an unknown id get the same null.
 *
 * Which albums a photo is in is in no other answer (query.ts): of a public
 * album the album list would do, and an unlisted one must not be named.
 */
import {
  albumPeriod,
  albumShowsSql,
  sortAlbum,
  type AlbumOrderRow,
  type AlbumSort,
} from "../../../shared/album/album";
import {
  CONTEXT_SIZE,
  contextStatements,
  levelsOf,
  MEDIA_SELECT,
  projectPhoto,
  READY,
  toContext,
  type Context,
  type MediaJoinRow,
} from "./query";
import type { AlbumJSON, AlbumSummaryJSON, MediaItemJSON } from "./types";

type AlbumRow = {
  id: number;
  public_id: string;
  title: string;
  description: string | null;
  visibility: "unlisted" | "public";
  sort: AlbumSort;
  cover_media_id: number | null;
  replaced_tag: string | null;
};

const ALBUM_COLUMNS = `a.id, a.public_id, a.title, a.description,
  a.visibility, a.sort, a.cover_media_id, a.replaced_tag`;

/** The photos the album `a` shows, from its rows of album_media. */
const SHOWN_PHOTOS = `album a
  CROSS JOIN album_media am ON am.album_id = a.id
  CROSS JOIN media m ON m.id = am.media_id AND ${READY}
    AND ${albumShowsSql("a", "m")}`;

/** An album that opens by its URL (its photos: ALBUM_PHOTOS_SQL). */
export const ALBUM_SQL = `SELECT ${ALBUM_COLUMNS} FROM album a
  WHERE a.public_id = ?1 AND a.visibility IN ('unlisted', 'public')`;

/** Its shown photos, as MEDIA_SELECT, with what the order goes by. */
export const ALBUM_PHOTOS_SQL = `${MEDIA_SELECT.replace(
  " FROM media m",
  `, m.id, am.position FROM ${SHOWN_PHOTOS}`,
)} WHERE a.public_id = ?1`;

/** The albums that are listed. */
export const ALBUM_LIST_SQL = `SELECT ${ALBUM_COLUMNS} FROM album a
  WHERE a.visibility = 'public'`;

/** What the list needs of their shown photos: no camera, no file. */
export const ALBUM_LIST_PHOTOS_SQL = `SELECT am.album_id, m.id, m.timestamp,
    m.metadata_visibility, am.position
  FROM ${SHOWN_PHOTOS} WHERE a.visibility = 'public'`;

/** The covers, projected like any photo (?1: their media ids, JSON). */
export const COVERS_SQL = `${MEDIA_SELECT.replace(
  " FROM media m",
  ", m.id FROM media m",
)} WHERE m.id IN (SELECT value FROM json_each(?1))
  AND ${READY} AND m.visibility = 'public'`;

type OrderColumns = {
  id: number;
  timestamp: string | null;
  metadata_visibility: string | null;
  position: number | null;
};

/** The rows in the album's order, each with its public time level. */
const inOrder = <T extends OrderColumns>(
  rows: readonly T[],
  sort: AlbumSort,
  ctx: Pick<Context, "site">,
): (T & AlbumOrderRow)[] =>
  sortAlbum(
    rows.map((r) => ({
      ...r,
      takenLevel: levelsOf(ctx.site, r.metadata_visibility).taken_at,
    })),
    sort,
  );

/** The chosen cover while the album shows it, else its first photo. */
const coverOf = <T extends { id: number }>(
  album: AlbumRow,
  photos: readonly T[],
): T | undefined =>
  photos.find((p) => p.id === album.cover_media_id) ?? photos[0];

const coverJSON = ({
  id,
  file,
  width,
  height,
  rotation,
  kind,
}: MediaItemJSON): AlbumSummaryJSON["cover"] => ({
  id,
  file,
  width,
  height,
  rotation,
  kind,
});

const summary = (
  album: AlbumRow,
  photos: readonly AlbumOrderRow[],
  cover: MediaItemJSON,
): AlbumSummaryJSON => ({
  id: album.public_id,
  title: album.title,
  description: album.description,
  count: photos.length,
  ...albumPeriod(photos),
  cover: coverJSON(cover),
  // Only a public album takes over its tag's links.
  replaced_tag: album.visibility === "public" ? album.replaced_tag : null,
});

/** A public or unlisted album that has something to show, by its id. */
export const getAlbum = async (
  db: D1Database,
  publicId: string,
): Promise<AlbumJSON | null> => {
  const results = await db.batch([
    ...contextStatements(db),
    db.prepare(ALBUM_SQL).bind(publicId),
    db.prepare(ALBUM_PHOTOS_SQL).bind(publicId),
  ]);
  const [albums, photoRows] = results.slice(CONTEXT_SIZE);
  const album = (albums.results ?? [])[0] as AlbumRow | undefined;
  if (!album) return null;
  const ctx = toContext(results);
  const rows = inOrder(
    (photoRows.results ?? []) as (MediaJoinRow & OrderColumns)[],
    album.sort,
    ctx,
  );
  const cover = coverOf(album, rows);
  if (!cover) return null;
  return {
    ...summary(album, rows, projectPhoto(cover, ctx)),
    visibility: album.visibility,
    photos: rows.map((r) => projectPhoto(r, ctx)),
  };
};

/** Public albums with something to show, the latest photos first. */
export const listAlbums = async (
  db: D1Database,
): Promise<AlbumSummaryJSON[]> => {
  const results = await db.batch([
    ...contextStatements(db, false),
    db.prepare(ALBUM_LIST_SQL),
    db.prepare(ALBUM_LIST_PHOTOS_SQL),
  ]);
  const ctx = toContext(results);
  const [albumRows, photoRows] = results.slice(CONTEXT_SIZE);
  const byAlbum = new Map<number, OrderColumns[]>();
  for (const r of (photoRows.results ?? []) as (OrderColumns & {
    album_id: number;
  })[]) {
    const own = byAlbum.get(r.album_id);
    if (own) own.push(r);
    else byAlbum.set(r.album_id, [r]);
  }
  const albums = ((albumRows.results ?? []) as AlbumRow[]).flatMap((album) => {
    const photos = inOrder(byAlbum.get(album.id) ?? [], album.sort, ctx);
    const cover = coverOf(album, photos);
    return cover ? [{ album, photos, cover: cover.id }] : [];
  });
  if (albums.length === 0) return [];
  const covers = new Map(
    (
      ((
        await db
          .prepare(COVERS_SQL)
          .bind(JSON.stringify([...new Set(albums.map((a) => a.cover))]))
          .all()
      ).results ?? []) as (MediaJoinRow & { id: number })[]
    ).map((r) => [r.id, projectPhoto(r, ctx)]),
  );
  return (
    albums
      // (No row when its cover stopped being public between the two reads;
      // that change makes a new content version, which has the album again.)
      .flatMap(({ album, photos, cover }) => {
        const photo = covers.get(cover);
        return photo ? [{ album, json: summary(album, photos, photo) }] : [];
      })
      .sort(
        (a, b) =>
          (a.json.last === null ? 1 : 0) - (b.json.last === null ? 1 : 0) ||
          (b.json.last ?? "").localeCompare(a.json.last ?? "") ||
          b.album.id - a.album.id,
      )
      .map(({ json }) => json)
  );
};
