import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { AlbumUndo } from "./album";
import {
  addToAlbum,
  albumFromTag,
  createAlbum,
  deleteAlbum,
  editAlbum,
  getAlbum,
  listAlbumChoices,
  listAlbums,
  listPhotoAlbums,
  moveInAlbum,
  planTagAlbum,
  removeFromAlbum,
  sortAlbumByTaken,
  undoAlbum,
} from "./db-album";
import { CONTENT_VERSION_KEY } from "./last-good";
import { migratedSqlite, sqliteD1 } from "./sqlite-d1";
import { UPLOAD_RULES_KEY } from "./upload-rules";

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
  media: raw
    .prepare("SELECT id, tags, tag_visibility, visibility FROM media")
    .all(),
  tags: raw.prepare("SELECT * FROM tag ORDER BY id").all(),
  cameras: raw.prepare("SELECT * FROM camera_tag").all(),
  fields: raw.prepare("SELECT * FROM tag_field").all(),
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
    expect(await addToAlbum(db, id, [3, 2, 99])).toEqual({
      title: "旅",
      added: [2],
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
    await undoes(s, async () => ({
      kind: "add",
      albumId: id,
      ids: (await addToAlbum(db, id, [3, 6, 7]))!.added,
    }));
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
    const t = await fromTag(db, "trip");
    raw.exec(later);
    expect(await undoAlbum(db, t.undo)).toMatchObject({ ok: false });
    expect(await getAlbum(db, t.id)).not.toBeNull();
  });

  it("does not undo a move over a later one", async () => {
    const { raw, db } = setup();
    const { id } = await createAlbum(db, { title: "A", ids: [1, 2, 3] });
    const undo = (await moveInAlbum(db, id, [3], 1))!;
    raw.exec(later);
    expect(await undoAlbum(db, undo)).toMatchObject({ ok: false });
    expect(await order(db, id)).toEqual([3, 1, 2]);
  });

  it("does not put a private tag's photos on a public tag of its name", async () => {
    const { raw, db } = setup();
    const { undo } = await fromTag(db, "memo");
    raw.exec("DELETE FROM tag WHERE name = 'memo'");
    raw.exec("INSERT INTO tag (name, public) VALUES ('memo', 1)");
    const before = snapshot(raw);
    expect(await undoAlbum(db, undo)).toMatchObject({ ok: false });
    expect(snapshot(raw)).toEqual(before);
  });
});

const fromTag = async (db: D1Database, tag: string) => {
  const r = await albumFromTag(db, tag);
  if (!r.ok) throw new Error(r.error);
  return r;
};

const tagsOf = (raw: DatabaseSync) =>
  Object.fromEntries(
    (
      raw.prepare("SELECT id, tags FROM media").all() as {
        id: number;
        tags: string;
      }[]
    ).map((r) => [r.id, JSON.parse(r.tags) as string[]]),
  );

describe("an album from a tag", () => {
  it("has its photos and its public state, and takes it off them", async () => {
    const { raw, db } = setup();
    expect(await planTagAlbum(db, "trip")).toEqual({
      tag: "trip",
      visibility: "public",
      count: 3,
      hidden: 1,
      kept: null,
      rules: 0,
    });
    const r = await fromTag(db, "trip");
    // The one in the trash too, so it is there when restored; not the one
    // that hides the tag.
    expect(await order(db, r.id)).toEqual([1, 2, 3, 4]);
    expect(raw.prepare("SELECT * FROM album").get()).toMatchObject({
      title: "trip",
      visibility: "public",
      replaced_tag: "trip",
    });
    expect(tagsOf(raw)).toMatchObject({
      1: ["film"],
      2: ["film"],
      3: [],
      4: [],
      // Keeps the tag, still hidden, and so the tag's row.
      5: ["trip"],
    });
    expect(
      raw.prepare("SELECT tag_visibility FROM media WHERE id = 5").get(),
    ).toEqual({ tag_visibility: '{"trip":"hidden"}' });
    expect(raw.prepare("SELECT public FROM tag WHERE id = 1").get()).toEqual({
      public: 1,
    });
  });

  it("removes the tag's row when no photo keeps it, and undoes it all", async () => {
    const s = setup();
    s.raw.exec("DELETE FROM media WHERE id = 5");
    await undoes(s, async () => (await fromTag(s.db, "trip")).undo);
    await fromTag(s.db, "trip");
    expect(
      s.raw.prepare("SELECT COUNT(*) AS n FROM tag WHERE name = 'trip'").get(),
    ).toEqual({ n: 0 });
  });

  it("undoes with a photo that hides the tag, too", async () => {
    const s = setup();
    await undoes(s, async () => (await fromTag(s.db, "trip")).undo);
  });

  it("keeps an edit made to a photo's tags before the undo", async () => {
    const { raw, db } = setup();
    const { undo } = await fromTag(db, "trip");
    raw.exec(`UPDATE media SET tags = '["sea","film"]' WHERE id = 2`);
    expect(await undoAlbum(db, undo)).toEqual({ ok: true });
    expect(tagsOf(raw)[2]).toEqual(["sea", "trip", "film"]);
  });

  it("is private from a private tag, whose name no link gives away", async () => {
    const { raw, db } = setup();
    await fromTag(db, "memo");
    expect(raw.prepare("SELECT * FROM album").get()).toMatchObject({
      title: "memo",
      visibility: "private",
      replaced_tag: null,
    });
  });

  it("does not take over links to a public tag that was never shown", async () => {
    const { raw, db } = setup();
    raw.exec("UPDATE media SET visibility = 'private'");
    await fromTag(db, "trip");
    expect(raw.prepare("SELECT replaced_tag FROM album").get()).toEqual({
      replaced_tag: null,
    });
  });

  it("leaves a tag with fields on its photos", async () => {
    const s = setup();
    const { raw, db } = s;
    raw.exec(`INSERT INTO tag_field (id, tag_id, label, type) VALUES (10, 1, '宿', 'text');
      UPDATE media SET tag_values = '{"10":"x"}' WHERE id = 1;`);
    const before = snapshot(raw);
    expect(await planTagAlbum(db, "trip")).toMatchObject({ kept: "fields" });
    await undoes(s, async () => (await fromTag(db, "trip")).undo);
    await fromTag(db, "trip");
    const after = snapshot(raw);
    expect([after.media, after.tags, after.fields]).toEqual([
      before.media,
      before.tags,
      before.fields,
    ]);
    // The tag still works, so its links do too.
    expect(raw.prepare("SELECT replaced_tag FROM album").get()).toEqual({
      replaced_tag: null,
    });
  });

  it("takes the photos a camera passes the tag on to, and leaves the tag", async () => {
    const { raw, db } = setup();
    raw.exec(
      "INSERT INTO camera_tag (camera_id, tag, propagate) VALUES (1, 'trip', 1)",
    );
    const before = snapshot(raw);
    expect(await planTagAlbum(db, "trip")).toMatchObject({
      kept: "camera",
      count: 4,
    });
    const r = await fromTag(db, "trip");
    expect(await order(db, r.id)).toEqual([1, 2, 3, 4, 7]);
    const after = snapshot(raw);
    expect([after.media, after.tags, after.cameras]).toEqual([
      before.media,
      before.tags,
      before.cameras,
    ]);
  });

  it("counts the upload rules that give the tag", async () => {
    const { raw, db } = setup();
    raw.prepare("INSERT INTO setting (key, value) VALUES (?, ?)").run(
      UPLOAD_RULES_KEY,
      JSON.stringify([
        { id: "a", actions: { tags: ["trip"] } },
        { id: "b", actions: { platform: "Real" } },
      ]),
    );
    expect(await planTagAlbum(db, "trip")).toMatchObject({ rules: 1 });
  });

  it("refuses a tag with no photo", async () => {
    const { db } = setup();
    expect((await albumFromTag(db, "nope")).ok).toBe(false);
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
