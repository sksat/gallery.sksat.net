import { describe, expect, it } from "vitest";
import {
  findSimilarPhoto,
  listMergeCandidates,
  MergeError,
  mergePhotos,
  NAMES_SQL,
  similarLookups,
  unmergePhoto,
} from "./db-merge";
import { listPhotoFiles } from "./db-retouch";
import { migratedSqlite, sqliteD1 } from "./sqlite-d1";

const sha = (c: string) => c.repeat(64);
const DIR = "/VRChat/2026-06";
const A = `${DIR}/VRChat_2026-06-04_03-20-34.513_4320x7680.png`;
const B = `${DIR}/VRChat_2026-06-04_03-20-34.513_4320x7680_DxO.jpg`;

const setup = () => {
  const raw = migratedSqlite();
  raw.exec(`
    INSERT INTO camera (id, slug, name) VALUES (1, 'vrc', 'VRChat');
    INSERT INTO tag (name, public) VALUES ('sky', 1), ('dxo', 1);
    INSERT INTO media (id, file, path, platform, public_id, sha256, size, visibility,
        timestamp, camera_id, tags, status) VALUES
      (1, '${A}', '${A}', 'VRChat', '2345678923', '${sha("1")}', 100, 'private',
       '2026-06-04T03:20:37.165+09:00', 1, '["sky"]', 'ready'),
      (2, '${B}', '${B}', 'VRChat', '3456789234', '${sha("2")}', 20, 'public',
       '2026-06-04T04:50:27+09:00', NULL, '["dxo","sky"]', 'ready'),
      (3, '/x/other.png', '/x/other.png', 'Real', '4567892345', '${sha("3")}', 5, 'public',
       NULL, NULL, '[]', 'ready');
    UPDATE media_file SET creator_tool = 'DxO PhotoLab 9.8.1', mime_type = 'image/jpeg',
      xmp_summary = '{"crs_count":3}' WHERE media_id = 2;
    INSERT INTO media_file (id, media_id, role, object_key, source_file_id, status, size, sha256) VALUES
      (50, 2, 'display', '/.derived/3456789234-bbbb.jpg',
       (SELECT id FROM media_file WHERE media_id = 2 AND role = 'original'), 'ready', 9, '${sha("9")}');
  `);
  return { raw, db: sqliteD1(raw) };
};

const photo = (raw: ReturnType<typeof migratedSqlite>, id: number) =>
  raw.prepare("SELECT * FROM media WHERE id = ?").get(id) as
    Record<string, unknown> | undefined;

describe("listMergeCandidates", () => {
  it("pairs the retouch with its original, with what they share and the defaults", async () => {
    const { db } = setup();
    const c = await listMergeCandidates(db);
    expect(c).toHaveLength(1);
    expect(c[0].original.id).toBe(1);
    expect(c[0].retouch.id).toBe(2);
    expect(c[0].retouch.creatorTool).toBe("DxO PhotoLab 9.8.1");
    expect(c[0].signals).toEqual({
      sameTime: false,
      sameCamera: false,
      tool: "DxO PhotoLab 9.8.1",
    });
    expect(c[0].defaults).toEqual({ visibility: null, show: true });
  });

  it("walks the live paths by their index only", () => {
    const { raw } = setup();
    const plan = (
      raw.prepare(`EXPLAIN QUERY PLAN ${NAMES_SQL}`).all() as {
        detail: string;
      }[]
    )
      .map((r) => r.detail)
      .join("\n");
    expect(plan).toMatch(/idx_media_path_live/);
    expect(plan).not.toMatch(/TEMP B-TREE/);
  });
});

describe("mergePhotos", () => {
  it("moves the retouch's files to the original's photo and leaves an alias", async () => {
    const { raw, db } = setup();
    const before = photo(raw, 2);
    expect(
      await mergePhotos(db, {
        into: 1,
        from: 2,
        visibility: "public",
        show: true,
      }),
    ).toEqual({
      alias: "3456789234",
    });
    expect(photo(raw, 2)).toBeUndefined();
    const merged = photo(raw, 1);
    expect(merged).toMatchObject({
      public_id: "2345678923",
      visibility: "public",
      camera_id: 1,
      tags: '["sky","dxo"]',
      timestamp: "2026-06-04T03:20:37.165+09:00",
    });
    const files = await listPhotoFiles(db, 1);
    expect(
      files.map((f) => [f.role, f.key, f.thumbKey, f.shown, f.creatorTool]),
    ).toEqual([
      ["original", A, A, false, null],
      ["edit", B, "/.derived/3456789234-bbbb.jpg", true, "DxO PhotoLab 9.8.1"],
    ]);
    // Made from the original; the display copy from the edit.
    const edit = raw
      .prepare(
        "SELECT id, source_file_id, sha256, mime_type FROM media_file WHERE object_key = ?",
      )
      .get(B) as Record<string, unknown>;
    expect(edit.source_file_id).toBe(files[0].id);
    expect(edit.sha256).toBe(sha("2"));
    expect(
      raw
        .prepare(
          "SELECT source_file_id, media_id FROM media_file WHERE role = 'display'",
        )
        .get(),
    ).toEqual({ source_file_id: edit.id, media_id: 1 });
    expect(
      raw
        .prepare("SELECT public_id, media_id, redirect FROM media_alias")
        .all(),
    ).toEqual([{ public_id: "3456789234", media_id: 1, redirect: 1 }]);
    expect(
      raw
        .prepare("SELECT value FROM setting WHERE key = 'content_version'")
        .get(),
    ).toBeTruthy();

    // Undone: the photo comes back as it was.
    expect(await unmergePhoto(db, "3456789234")).toEqual({ id: 2, path: B });
    const back = photo(raw, 2);
    expect({ ...back, updated_at: null, resized_at: null }).toEqual({
      ...before,
      updated_at: null,
      resized_at: null,
    });
    expect(photo(raw, 1)).toMatchObject({
      visibility: "private",
      tags: '["sky"]',
      camera_id: 1,
      active_file_id: null,
    });
    expect((await listPhotoFiles(db, 1)).map((f) => f.key)).toEqual([A]);
    expect(
      (await listPhotoFiles(db, 2)).map((f) => [
        f.role,
        f.key,
        f.thumbKey,
        f.creatorTool,
      ]),
    ).toEqual([
      ["original", B, "/.derived/3456789234-bbbb.jpg", "DxO PhotoLab 9.8.1"],
    ]);
    expect(raw.prepare("SELECT count(*) AS n FROM media_alias").get()).toEqual({
      n: 0,
    });
  });

  it("keeps the shown file and the visibility when asked to", async () => {
    const { raw, db } = setup();
    await mergePhotos(db, {
      into: 1,
      from: 2,
      visibility: "private",
      show: false,
    });
    expect(photo(raw, 1)).toMatchObject({
      visibility: "private",
      active_file_id: null,
    });
  });

  describe("each image's rotation (0023)", () => {
    const own = (raw: ReturnType<typeof migratedSqlite>) =>
      raw
        .prepare(
          `SELECT media_id, role, object_key AS key, rotation FROM media_file
           WHERE role IN ('original', 'edit') ORDER BY media_id, role = 'edit', id`,
        )
        .all();
    const turned = (raw: ReturnType<typeof migratedSqlite>, id: number) =>
      (photo(raw, id) as { rotation: number }).rotation;

    it("keeps the rotation the retouch was seen at, 0 too, and both back on undo", async () => {
      const { raw, db } = setup();
      // The original turned (its photo shows it), the retouch not.
      raw.exec("UPDATE media SET rotation = 90 WHERE id = 1");
      const before = own(raw);
      await mergePhotos(db, { into: 1, from: 2, show: true });
      expect(own(raw)).toEqual([
        { media_id: 1, role: "original", key: A, rotation: 90 },
        // Its own 0, not following the original's 90.
        { media_id: 1, role: "edit", key: B, rotation: 0 },
        { media_id: 3, role: "original", key: "/x/other.png", rotation: 0 },
      ]);
      expect(turned(raw, 1)).toBe(0);
      // Not shown: the photo is shown as before.
      await unmergePhoto(db, "3456789234");
      expect(own(raw)).toEqual(before);
      expect(turned(raw, 1)).toBe(90);
      expect(turned(raw, 2)).toBe(0);
    });

    it("brings a retouch's own edits with their rotations, and back exactly", async () => {
      const { raw, db } = setup();
      raw.exec(`
        UPDATE media SET rotation = 90 WHERE id = 1;
        UPDATE media SET rotation = 270 WHERE id = 2;
        INSERT INTO media_file (id, media_id, role, object_key, source_file_id, status) VALUES
          (60, 2, 'edit', '/x/b_follow.jpg',
           (SELECT id FROM media_file WHERE media_id = 2 AND role = 'original'), 'ready'),
          (61, 2, 'edit', '/x/b_own.jpg',
           (SELECT id FROM media_file WHERE media_id = 2 AND role = 'original'), 'ready');
        UPDATE media_file SET rotation = 180 WHERE id = 61;
        UPDATE media SET active_file_id = 61 WHERE id = 2;`);
      expect(turned(raw, 2)).toBe(180);
      const before = own(raw);
      const beforePhoto = photo(raw, 2);
      await mergePhotos(db, { into: 1, from: 2, show: false });
      expect(
        (own(raw) as { media_id: number; key: string; rotation: number }[])
          .filter((f) => f.media_id === 1)
          .map((f) => [f.key, f.rotation]),
      ).toEqual([
        [A, 90],
        [B, 270],
        // The one that followed its original takes that rotation.
        ["/x/b_follow.jpg", 270],
        ["/x/b_own.jpg", 180],
      ]);
      expect(turned(raw, 1)).toBe(90);
      await unmergePhoto(db, "3456789234");
      expect(own(raw)).toEqual(before);
      // (Its files come back with new ids.)
      const same = { updated_at: null, resized_at: null, active_file_id: null };
      expect({ ...photo(raw, 2), ...same }).toEqual({
        ...beforePhoto,
        ...same,
      });
      expect((await listPhotoFiles(db, 2)).find((f) => f.shown)?.key).toBe(
        "/x/b_own.jpg",
      );
      expect(turned(raw, 1)).toBe(90);
    });
  });

  it("never makes the original more visible unless asked", async () => {
    const { raw, db } = setup();
    // 2 (public) into 1 (private): stays private, but shows the retouch.
    await mergePhotos(db, { into: 1, from: 2 });
    expect(photo(raw, 1)).toMatchObject({ visibility: "private" });
    expect((await listPhotoFiles(db, 1)).find((f) => f.shown)?.key).toBe(B);
  });

  it("keeps hidden what either photo hid, and puts the original's choices back on undo", async () => {
    const { raw, db } = setup();
    // The retouch hid its tag `dxo` (0021) and its field 7's value (0010);
    // the original shows field 8 and has a value of its own for it.
    raw.exec(`
      UPDATE media SET tag_visibility = '{"dxo":"hidden"}',
        tag_values = '{"7":"a","8":"b"}',
        tag_value_visibility = '{"7":"hidden","8":"hidden"}' WHERE id = 2;
      UPDATE media SET tag_values = '{"8":"own"}',
        tag_value_visibility = '{"8":"shown","9":"shown"}' WHERE id = 1;
    `);
    await mergePhotos(db, {
      into: 1,
      from: 2,
      visibility: "public",
      show: true,
    });
    expect(photo(raw, 1)).toMatchObject({
      tags: '["sky","dxo"]',
      tag_visibility: '{"dxo":"hidden"}',
      tag_values: '{"7":"a","8":"own"}',
      tag_value_visibility: '{"7":"hidden","8":"hidden","9":"shown"}',
    });
    await unmergePhoto(db, "3456789234");
    expect(photo(raw, 1)).toMatchObject({
      tag_visibility: null,
      tag_values: '{"8":"own"}',
      tag_value_visibility: '{"8":"shown","9":"shown"}',
    });
  });

  it("leaves a change made after the merge when it is undone", async () => {
    const { raw, db } = setup();
    await mergePhotos(db, {
      into: 1,
      from: 2,
      visibility: "public",
      show: true,
    });
    raw.exec(
      "UPDATE media SET visibility = 'unlisted', tags = '[\"x\"]' WHERE id = 1",
    );
    await unmergePhoto(db, "3456789234");
    expect(photo(raw, 1)).toMatchObject({
      visibility: "unlisted",
      tags: '["x"]',
      camera_id: 1,
    });
  });

  it("leads a private photo's id nowhere", async () => {
    const { raw, db } = setup();
    // 1 (private) into 3 (public): stays public, keeps its own file.
    await mergePhotos(db, { into: 3, from: 1 });
    expect(photo(raw, 3)).toMatchObject({
      visibility: "public",
      active_file_id: null,
    });
    expect(
      raw.prepare("SELECT public_id, redirect FROM media_alias").all(),
    ).toEqual([{ public_id: "2345678923", redirect: 0 }]);
  });

  it("carries earlier aliases along, and back", async () => {
    const { raw, db } = setup();
    raw.exec(
      `INSERT INTO media_alias (public_id, media_id) VALUES ('5678923456', 2)`,
    );
    await mergePhotos(db, {
      into: 1,
      from: 2,
      visibility: "public",
      show: true,
    });
    expect(
      raw
        .prepare(
          "SELECT public_id, media_id FROM media_alias ORDER BY public_id",
        )
        .all(),
    ).toEqual([
      { public_id: "3456789234", media_id: 1 },
      { public_id: "5678923456", media_id: 1 },
    ]);
    await unmergePhoto(db, "3456789234");
    expect(
      raw.prepare("SELECT public_id, media_id FROM media_alias").all(),
    ).toEqual([{ public_id: "5678923456", media_id: 2 }]);
  });

  describe("albums (0024)", () => {
    // Photo 1 (the original) is private, photo 2 (the retouch) public.
    const withAlbums = () => {
      const s = setup();
      s.raw.exec(`
        INSERT INTO album (id, public_id, title, visibility, sort, cover_media_id) VALUES
          (1, 'abxxxxxxxa', 'A', 'public', 'manual', 2),
          (2, 'abxxxxxxxb', 'B', 'private', 'taken', NULL);
        INSERT INTO album_media (album_id, media_id, position, added_at) VALUES
          (1, 3, 0, 't0'), (1, 2, 1, 't1'),
          (2, 1, NULL, 't2'), (2, 2, NULL, 't3');`);
      return s;
    };
    const state = (raw: ReturnType<typeof migratedSqlite>) => ({
      photos: raw
        .prepare("SELECT * FROM album_media ORDER BY album_id, media_id")
        .all(),
      covers: raw.prepare("SELECT id, cover_media_id FROM album").all(),
    });

    it("gives the merged photo the retouch's places and cover, and back on undo", async () => {
      const { raw, db } = withAlbums();
      const before = state(raw);
      const { alias } = await mergePhotos(db, {
        into: 1,
        from: 2,
        visibility: "public",
      });
      expect(state(raw)).toEqual({
        photos: [
          { album_id: 1, media_id: 1, position: 1, added_at: "t1" },
          { album_id: 1, media_id: 3, position: 0, added_at: "t0" },
          { album_id: 2, media_id: 1, position: null, added_at: "t2" },
        ],
        covers: [
          { id: 1, cover_media_id: 1 },
          { id: 2, cover_media_id: null },
        ],
      });
      await unmergePhoto(db, alias);
      expect(state(raw)).toEqual(before);
    });

    it("shows no photo in an album that did not show the retouch", async () => {
      const { raw, db } = withAlbums();
      raw.exec(`UPDATE media SET visibility = 'private' WHERE id = 2;
        UPDATE media SET visibility = 'public' WHERE id = 1;`);
      const before = state(raw);
      const { alias } = await mergePhotos(db, { into: 1, from: 2 });
      expect(photo(raw, 1)?.visibility).toBe("public");
      expect(
        raw
          .prepare("SELECT media_id FROM album_media WHERE album_id = 1")
          .all(),
      ).toEqual([{ media_id: 3 }]);
      await unmergePhoto(db, alias);
      expect(state(raw)).toEqual(before);
    });

    it("keeps what was done to the album after the merge when it is undone", async () => {
      const album1 = "SELECT media_id FROM album_media WHERE album_id = 1";
      // Taken out: the retouch does not come back into it.
      const out = withAlbums();
      const m1 = await mergePhotos(out.db, { into: 1, from: 2 });
      out.raw.exec(
        "DELETE FROM album_media WHERE album_id = 1 AND media_id = 1",
      );
      await unmergePhoto(out.db, m1.alias);
      expect(out.raw.prepare(album1).all()).toEqual([{ media_id: 3 }]);
      // Taken out and added again: that one stays.
      const again = withAlbums();
      const m2 = await mergePhotos(again.db, { into: 1, from: 2 });
      again.raw.exec(
        "UPDATE album_media SET added_at = 't9' WHERE album_id = 1 AND media_id = 1",
      );
      await unmergePhoto(again.db, m2.alias);
      expect(again.raw.prepare(album1).all()).toEqual([
        { media_id: 1 },
        { media_id: 3 },
      ]);
      // Moved: the retouch takes the place it has now.
      const moved = withAlbums();
      const m3 = await mergePhotos(moved.db, { into: 1, from: 2 });
      moved.raw.exec(
        "UPDATE album_media SET position = 5 WHERE album_id = 1 AND media_id = 1",
      );
      await unmergePhoto(moved.db, m3.alias);
      expect(
        moved.raw
          .prepare(
            "SELECT position FROM album_media WHERE media_id = 2 AND album_id = 1",
          )
          .get(),
      ).toEqual({ position: 5 });
    });

    it("counts as a change of the albums, for their own undo", async () => {
      const { raw, db } = withAlbums();
      raw.exec("UPDATE album SET updated_at = 'before'");
      const { alias } = await mergePhotos(db, { into: 1, from: 2 });
      const at = () =>
        raw.prepare("SELECT DISTINCT updated_at AS at FROM album").all();
      expect(at()).not.toContainEqual({ at: "before" });
      raw.exec("UPDATE album SET updated_at = 'before'");
      await unmergePhoto(db, alias);
      expect(at()).not.toContainEqual({ at: "before" });
    });

    it("leaves an album deleted since the merge alone when it is undone", async () => {
      const { raw, db } = withAlbums();
      const { alias } = await mergePhotos(db, { into: 1, from: 2 });
      raw.exec("DELETE FROM album WHERE id = 1");
      await unmergePhoto(db, alias);
      expect(state(raw).photos).toHaveLength(2);
    });
  });

  it("refuses itself, a photo gone, a camera picture and an unfinished upload", async () => {
    const { raw, db } = setup();
    await expect(
      mergePhotos(db, { into: 1, from: 1, visibility: "public", show: true }),
    ).rejects.toThrow(MergeError);
    await expect(
      mergePhotos(db, { into: 1, from: 9, visibility: "public", show: true }),
    ).rejects.toThrow(MergeError);
    raw.exec(
      "INSERT INTO camera_image (camera_id, media_id, position) VALUES (1, 2, 0)",
    );
    await expect(
      mergePhotos(db, { into: 1, from: 2, visibility: "public", show: true }),
    ).rejects.toThrow(/カメラの写真/);
    raw.exec("DELETE FROM camera_image");
    raw.exec(
      `INSERT INTO media_file (media_id, role, object_key, status) VALUES (2, 'edit', '/x/up.jpg', 'uploading')`,
    );
    await expect(
      mergePhotos(db, { into: 1, from: 2, visibility: "public", show: true }),
    ).rejects.toThrow(/未完了/);
  });

  it("refuses an undo while the photo it went into was merged on, and a path taken meanwhile is numbered", async () => {
    const { raw, db } = setup();
    await mergePhotos(db, {
      into: 1,
      from: 2,
      visibility: "public",
      show: true,
    });
    await mergePhotos(db, {
      into: 3,
      from: 1,
      visibility: "public",
      show: false,
    });
    await expect(unmergePhoto(db, "3456789234")).rejects.toThrow(/先にそちら/);
    await unmergePhoto(db, "2345678923");
    raw.exec(`UPDATE media SET path = '${B}' WHERE id = 3`);
    expect(await unmergePhoto(db, "3456789234")).toEqual({
      id: 2,
      path: `${DIR}/VRChat_2026-06-04_03-20-34.513_4320x7680_DxO-1.jpg`,
    });
  });

  it("never lets a photo take an alias's public id", async () => {
    const { raw, db } = setup();
    await mergePhotos(db, {
      into: 1,
      from: 2,
      visibility: "public",
      show: true,
    });
    expect(() =>
      raw.exec(
        `INSERT INTO media (file, platform, public_id) VALUES ('/n.png', 'Real', '3456789234')`,
      ),
    ).toThrow(/alias/);
    expect(() =>
      raw.exec(
        `INSERT INTO media_alias (public_id, media_id) VALUES ('2345678923', 1)`,
      ),
    ).toThrow(/public id/);
  });
});

describe("findSimilarPhoto", () => {
  it("finds the plainest photo an upload's name comes from, in its folder", async () => {
    const { db } = setup();
    const hint = {
      timestamp: "2026-06-04T03:20:37+09:00",
      creatorTool: "DxO PhotoLab 9.8.1",
    };
    expect(
      await findSimilarPhoto(
        db,
        `${DIR}/VRChat_2026-06-04_03-20-34.513_4320x7680_DxO-Edit.jpg`,
        99,
        hint,
      ),
    ).toMatchObject({
      id: 1,
      path: A,
      signals: { sameTime: true, tool: "DxO PhotoLab 9.8.1" },
    });
    // The same name (numbered on upload) is one too.
    expect(await findSimilarPhoto(db, A, 99, hint)).toMatchObject({ id: 1 });
    // Not itself, not another folder.
    expect(await findSimilarPhoto(db, A, 1, hint)).toBeNull();
    expect(await findSimilarPhoto(db, "/y/other_DxO.png", 99, hint)).toBeNull();
  });

  it("never a video (0025), as a phone names a live photo's two files", async () => {
    const { raw, db } = setup();
    raw.exec(`
      INSERT INTO media (id, file, path, platform, public_id, kind) VALUES
        (10, '/p/IMG_1.mov', '/p/IMG_1.mov', 'Real', '5678923456', 'video'),
        (11, '/p/IMG_1_DxO.jpg', '/p/IMG_1_DxO.jpg', 'Real', '6789234567', 'image')`);
    const hint = { timestamp: null, creatorTool: null };
    expect(await findSimilarPhoto(db, "/p/IMG_1.jpg", 99, hint)).toBeNull();
    // Nor a pair to merge, and refused when asked for.
    expect(
      (await listMergeCandidates(db)).map((c) => c.original.id),
    ).not.toContain(10);
    for (const [into, from] of [
      [10, 11],
      [11, 10],
    ]) {
      await expect(mergePhotos(db, { into, from })).rejects.toThrow(
        "動画は統合できません",
      );
    }
    expect(photo(raw, 10)).toBeDefined();
    expect(photo(raw, 11)).toBeDefined();
  });

  it("reads a range of the live paths per name", () => {
    const { raw } = setup();
    for (const l of similarLookups(`${DIR}/a_DxO.jpg`)) {
      const plan = (
        raw.prepare(`EXPLAIN QUERY PLAN ${l.sql}`).all(l.lo, l.hi, 1) as {
          detail: string;
        }[]
      )
        .map((r) => r.detail)
        .join("\n");
      expect(plan).toMatch(
        /SEARCH media USING INDEX idx_media_path_live \(path>\? AND path<\?\)/,
      );
    }
  });
});
