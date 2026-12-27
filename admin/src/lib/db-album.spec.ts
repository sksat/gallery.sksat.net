import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { AlbumUndo } from "./album";
import {
  addToAlbum,
  createAlbum,
  deleteAlbum,
  editAlbum,
  getAlbum,
  listAlbumChoices,
  listAlbums,
  listPhotoAlbums,
  moveInAlbum,
  removeFromAlbum,
  sortAlbumByTaken,
  undoAlbum,
} from "./db-album";
import { CONTENT_VERSION_KEY } from "./last-good";
import { migratedSqlite, sqliteD1 } from "./sqlite-d1";

const setup = () => {
  const raw = migratedSqlite();
  raw.exec(`
    INSERT INTO camera (id, slug, name) VALUES (1, 'gr', 'GR');
    INSERT INTO tag (id, name, public) VALUES (1, 'trip', 1), (2, 'film', 1), (3, 'memo', 0);
    INSERT INTO media (id, file, platform, timestamp, visibility, tags, camera_id, status, trashed_at, tag_visibility) VALUES
      (1, '/a.jpg', 'Real', '2026-10-01T10:00:00+08:00', 'public',   '["trip","film"]', 1, 'ready', NULL, NULL),
      (2, '/b.jpg', 'Real', '2026-10-02T10:00:00+08:00', 'private',  '["film","trip"]', NULL, 'ready', NULL, NULL),
      (3, '/c.jpg', 'Real', '2026-10-03T10:00:00+08:00', 'unlisted', '["trip"]', NULL, 'ready', NULL, NULL),
      (4, '/d.jpg', 'Real', '2026-10-04T10:00:00+08:00', 'public',   '["trip"]', NULL, 'ready', '2026-11-01T00:00:00Z', NULL),
      (5, '/e.jpg', 'Real', '2026-10-05T10:00:00+08:00', 'public',   '["trip"]', NULL, 'ready', NULL, '{"trip":"hidden"}'),
      (6, '/f.jpg', 'Real', '2026-10-06T10:00:00+08:00', 'public',   '["memo"]', NULL, 'ready', NULL, NULL),
      (7, '/g.jpg', 'Real', NULL,                        'public',   '[]', 1, 'ready', NULL, NULL);
  `);
  return { raw, db: sqliteD1(raw) };
};

const version = (raw: DatabaseSync) =>
  (
    raw
      .prepare("SELECT value FROM setting WHERE key = ?")
      .get(CONTENT_VERSION_KEY) as { value: string } | undefined
  )?.value;

/** Everything a change here may touch (not the times of change). */
const snapshot = (raw: DatabaseSync) => ({
  albums: raw
    .prepare(
      `SELECT id, public_id, title, description, visibility, sort,
              cover_media_id, replaced_tag, created_at FROM album ORDER BY id`,
    )
    .all(),
  photos: raw
    .prepare("SELECT * FROM album_media ORDER BY album_id, media_id")
    .all(),
  media: raw.prepare("SELECT * FROM media").all(),
});

/** `change` alters something and bumps; undoing it alters it all back. */
const undoes = async (
  { raw, db }: ReturnType<typeof setup>,
  change: () => Promise<AlbumUndo>,
) => {
  const before = snapshot(raw);
  const v0 = version(raw);
  const undo = await change();
  const v1 = version(raw);
  expect(v1).not.toBe(v0);
  expect(snapshot(raw)).not.toEqual(before);
  // As the browser sends it back.
  const sent = JSON.parse(JSON.stringify(undo)) as AlbumUndo;
  expect(await undoAlbum(db, sent)).toEqual({ ok: true });
  expect(snapshot(raw)).toEqual(before);
  expect(version(raw)).not.toBe(v1);
};

const order = async (db: D1Database, id: number) =>
  (await getAlbum(db, id))?.photos.map((p) => p.id);

describe("an album's photos", () => {
  it("are added once, in the order of the time taken", async () => {
    const { db } = setup();
    const { id, added } = await createAlbum(db, {
      title: "旅",
      ids: [7, 3, 1],
    });
    expect(added).toBe(3);
    expect(await order(db, id)).toEqual([1, 3, 7]);
    // 3 is in it already, 99 is no photo.
    expect(await addToAlbum(db, id, [3, 2, 99])).toMatchObject({
      title: "旅",
      undo: { ids: [2] },
    });
    expect(await order(db, id)).toEqual([1, 2, 3, 7]);
    expect(await addToAlbum(db, 99, [1])).toBeNull();
  });

  it("keep a photo in several albums, and leave the photos alone", async () => {
    const { raw, db } = setup();
    const a = await createAlbum(db, { title: "A", ids: [1, 2] });
    const b = await createAlbum(db, { title: "B", ids: [1] });
    expect((await listPhotoAlbums(db, 1)).map((x) => x.title)).toEqual([
      "A",
      "B",
    ]);
    const media = snapshot(raw).media;
    await removeFromAlbum(db, a.id, [1]);
    await deleteAlbum(db, b.id);
    expect(await listPhotoAlbums(db, 1)).toEqual([]);
    expect(snapshot(raw).media).toEqual(media);
  });

  it("say what is not shown and why", async () => {
    const { db } = setup();
    const { id } = await createAlbum(db, {
      title: "旅",
      visibility: "public",
      ids: [1, 2, 3, 4],
    });
    expect(await getAlbum(db, id)).toMatchObject({
      count: 3,
      shown: 1,
      notShown: [
        { reason: "private", count: 1 },
        { reason: "unlisted", count: 1 },
        { reason: "trashed", count: 1 },
      ],
      coverNow: 1,
    });
    // The chosen cover is not shown while the album is public.
    await editAlbum(db, id, { coverId: 3 });
    expect((await getAlbum(db, id))?.coverNow).toBe(1);
    await editAlbum(db, id, { visibility: "unlisted" });
    expect((await getAlbum(db, id))?.coverNow).toBe(3);
  });

  it("are listed with the counts, and offered with how many are in", async () => {
    const { db } = setup();
    const a = await createAlbum(db, { title: "A", ids: [1, 2, 4] });
    const b = await createAlbum(db, { title: "B" });
    expect(await listAlbums(db)).toMatchObject([
      { id: a.id, count: 2, first: "2026-10-01", last: "2026-10-02" },
      { id: b.id, count: 0, cover: null },
    ]);
    const choices = await listAlbumChoices(db, [1, 3, 4]);
    expect(choices.find((c) => c.id === a.id)).toMatchObject({
      count: 3,
      has: 2,
      cover: { file: "/a.jpg" },
    });
    expect(choices.find((c) => c.id === b.id)).toMatchObject({ has: 0 });
  });
});

describe("the order", () => {
  it("becomes the owner's with the first move, writing only what moved", async () => {
    const { raw, db } = setup();
    const { id } = await createAlbum(db, { title: "旅", ids: [1, 2, 3, 6] });
    await moveInAlbum(db, id, [6], 2);
    expect(await order(db, id)).toEqual([1, 6, 2, 3]);
    const next = await moveInAlbum(db, id, [3], 2);
    expect(await order(db, id)).toEqual([1, 6, 3, 2]);
    expect(next?.positions.map(([p]) => p).sort()).toEqual([2, 3]);
    // Added later: at the end, not by its time.
    await addToAlbum(db, id, [5]);
    expect(await order(db, id)).toEqual([1, 6, 3, 2, 5]);
    await sortAlbumByTaken(db, id);
    expect(await order(db, id)).toEqual([1, 2, 3, 5, 6]);
    expect(raw.prepare("SELECT sort FROM album").get()).toEqual({
      sort: "taken",
    });
  });
});

describe("undo", () => {
  it("puts back exactly what each change changed", async () => {
    const s = setup();
    const { db } = s;
    const { id } = await createAlbum(db, { title: "旅", ids: [1, 2, 3] });
    await moveInAlbum(db, id, [3], 1);
    await editAlbum(db, id, { coverId: 2, description: "d" });

    await undoes(
      s,
      async () => (await createAlbum(db, { title: "B", ids: [1] })).undo,
    );
    await undoes(s, async () => (await addToAlbum(db, id, [3, 6, 7]))!.undo);
    await undoes(s, async () => ({
      kind: "remove",
      albumId: id,
      rows: await removeFromAlbum(db, id, [2, 3]),
    }));
    await undoes(s, async () => (await moveInAlbum(db, id, [1, 2], 3))!);
    await undoes(s, () => sortAlbumByTaken(db, id));
    await undoes(
      s,
      async () =>
        (await editAlbum(db, id, {
          title: "T",
          description: null,
          visibility: "public",
          coverId: null,
        }))!,
    );
    // Written by hand, and kept all the same.
    s.raw.exec("UPDATE album SET replaced_tag = 'trip'");
    await undoes(s, async () => ({
      kind: "delete",
      album: (await deleteAlbum(db, id))!,
    }));
  });
});

describe("an undo after a later change (another tab)", () => {
  const later = "UPDATE album SET updated_at = '2030-01-01T00:00:00.000Z'";

  it("takes back only the fields that are still as it left them", async () => {
    const { db } = setup();
    const { id } = await createAlbum(db, { title: "A" });
    const undo = (await editAlbum(db, id, {
      title: "B",
      visibility: "public",
    }))!;
    await editAlbum(db, id, { title: "C" });
    expect(await undoAlbum(db, undo)).toEqual({ ok: true });
    expect(await getAlbum(db, id)).toMatchObject({
      title: "C",
      visibility: "private",
    });
    // Nothing of it is left to take back.
    expect(await undoAlbum(db, undo)).toMatchObject({ ok: false });
  });

  it("does not delete an album that was edited since", async () => {
    const { raw, db } = setup();
    const { id, undo } = await createAlbum(db, { title: "A", ids: [1] });
    raw.exec(later);
    expect(await undoAlbum(db, undo)).toMatchObject({ ok: false });
    expect(await getAlbum(db, id)).not.toBeNull();
  });

  it("does not take out a photo that was added again since", async () => {
    const { raw, db } = setup();
    const { id } = await createAlbum(db, { title: "A" });
    const { undo } = (await addToAlbum(db, id, [1, 2]))!;
    await removeFromAlbum(db, id, [1]);
    await addToAlbum(db, id, [1]);
    raw.exec(
      "UPDATE album_media SET added_at = '2030-01-01T00:00:00.000Z' WHERE media_id = 1",
    );
    expect(await undoAlbum(db, undo)).toEqual({ ok: true });
    expect(await order(db, id)).toEqual([1]);
  });

  it("does not undo a move over a later one", async () => {
    const { raw, db } = setup();
    const { id } = await createAlbum(db, { title: "A", ids: [1, 2, 3] });
    const undo = (await moveInAlbum(db, id, [3], 1))!;
    raw.exec(later);
    expect(await undoAlbum(db, undo)).toMatchObject({ ok: false });
    expect(await order(db, id)).toEqual([3, 1, 2]);
  });
});

describe("query plans", () => {
  it("reads one album's photos, and a photo's albums, by index", async () => {
    const { raw } = setup();
    const {
      ALBUM_PHOTOS_SQL,
      ALBUMS_OF_SQL,
      PHOTO_ALBUMS_SQL,
      SET_POSITIONS_SQL,
    } = await import("./db-album");
    const plan = (sql: string, ...args: (string | number)[]) =>
      (
        raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args) as {
          detail: string;
        }[]
      )
        .map((r) => r.detail)
        .join("\n");
    expect(plan(ALBUM_PHOTOS_SQL, 1)).not.toContain("SCAN");
    expect(plan(PHOTO_ALBUMS_SQL, 1)).toContain("idx_album_media_media");
    expect(plan(PHOTO_ALBUMS_SQL, 1)).not.toContain("SCAN");
    expect(plan(ALBUMS_OF_SQL, "[1]")).toContain("idx_album_media_media");
    // A move finds each photo by its key, not the list again per photo.
    expect(plan(SET_POSITIONS_SQL, 1, "[[1,0]]")).toMatch(
      /SCAN j[^]*SEARCH am USING .*\(media_id=\? AND album_id=\?\)/,
    );
  });
});
