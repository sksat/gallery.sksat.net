// Which photos an album shows, on the admin's real migrations (as
// query.spec.ts): the whole matrix of the album's visibility, the photo's,
// and whether the photo is ready or in the trash.
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { getAlbum, listAlbums } from "./album";
import { getMedia, listCameras, listPublicMedia } from "./query";
import { respond } from "./respond";
import { parseRoute } from "./route";
import { d1, migratedDb } from "./sqlite-d1.test-helper";

const VISIBILITIES = ["private", "unlisted", "public"] as const;
const STATES = ["ready", "trashed", "uploading"] as const;

/** The photo's public id: "p", its visibility and state, padded. */
const photoId = (visibility: string, state: string) =>
  `${{ private: "pv", unlisted: "un", public: "pu" }[visibility]}${
    { ready: "rd", trashed: "tr", uploading: "up" }[state]
  }xxxxxx`;

const ALBUM = "aabbccddee";

/** One photo of each visibility and state, all in one album. */
const setup = (albumVisibility: string) => {
  const db = migratedDb();
  db.exec("INSERT INTO camera (id, slug, name) VALUES (1, 'cam', 'Cam')");
  let id = 0;
  for (const visibility of VISIBILITIES) {
    for (const state of STATES) {
      id++;
      db.prepare(
        `INSERT INTO media (id, public_id, file, platform, timestamp, visibility,
           status, trashed_at, camera_id, tags)
         VALUES (?, ?, ?, 'Real', ?, ?, ?, ?, 1, '["hidden-name"]')`,
      ).run(
        id,
        photoId(visibility, state),
        `/p${id}.jpg`,
        `2026-10-0${id}T10:00:00+08:00`,
        visibility,
        state === "uploading" ? "uploading" : "ready",
        state === "trashed" ? "2026-11-01T00:00:00Z" : null,
      );
    }
  }
  db.prepare(
    `INSERT INTO album (id, public_id, title, description, visibility)
     VALUES (1, ?, 'Trip', 'A trip', ?)`,
  ).run(ALBUM, albumVisibility);
  db.exec(
    "INSERT INTO album_media (album_id, media_id) SELECT 1, id FROM media",
  );
  return { raw: db, db: d1(db) };
};

const photoRow = (raw: DatabaseSync, publicId: string) =>
  (
    raw.prepare("SELECT id FROM media WHERE public_id = ?").get(publicId) as {
      id: number;
    }
  ).id;

describe("album visibility × photo visibility × state", () => {
  // The whole rule: an unlisted album shows unlisted photos too, a public
  // one only public photos; a private album nothing at all; and nothing
  // private, in the trash or not finished ever.
  const shown = new Set([
    "unlisted/unlisted/ready",
    "unlisted/public/ready",
    "public/public/ready",
  ]);
  for (const album of VISIBILITIES) {
    for (const visibility of VISIBILITIES) {
      for (const state of STATES) {
        const expected = shown.has(`${album}/${visibility}/${state}`);
        it(`${album} album, ${visibility} photo, ${state}: ${expected ? "shown" : "not shown"}`, async () => {
          const { raw, db } = setup(album);
          const id = photoId(visibility, state);
          const got = await getAlbum(db, ALBUM);
          expect((got?.photos ?? []).some((p) => p.id === id)).toBe(expected);
          // Alone in the album: also its count, cover and period.
          raw
            .prepare("DELETE FROM album_media WHERE media_id <> ?")
            .run(photoRow(raw, id));
          const alone = await getAlbum(db, ALBUM);
          expect(alone?.count ?? 0).toBe(expected ? 1 : 0);
          expect(alone?.cover?.id ?? null).toBe(expected ? id : null);
          expect(typeof alone?.first === "string").toBe(expected);
          // Nothing in the answer names a photo that is not shown.
          if (!expected) expect(JSON.stringify(alone)).not.toContain(id);
        });
      }
    }
  }
});

describe("getAlbum", () => {
  it("answers a private album, one with nothing to show and an unknown one alike", async () => {
    const answers = [];
    const priv = setup("private");
    answers.push(await respond(priv.db, parseRoute(`/api/album/${ALBUM}`)!));
    const empty = setup("public");
    empty.raw.exec("DELETE FROM album_media");
    answers.push(await respond(empty.db, parseRoute(`/api/album/${ALBUM}`)!));
    answers.push(await respond(empty.db, parseRoute("/api/album/zzzzzzzzzz")!));
    // The same as a photo that does not exist.
    answers.push(await respond(empty.db, parseRoute("/api/media/zzzzzzzzzz")!));
    expect(answers).toEqual(
      answers.map(() => ({ status: 404, body: '{"error":"not found"}' })),
    );
  });

  it("drops the unlisted photos, cover included, as soon as the album is public", async () => {
    const { raw, db } = setup("unlisted");
    const unlisted = photoId("unlisted", "ready");
    raw
      .prepare("UPDATE album SET cover_media_id = ?")
      .run(photoRow(raw, unlisted));
    const before = await getAlbum(db, ALBUM);
    expect(before).toMatchObject({
      visibility: "unlisted",
      count: 2,
      cover: { id: unlisted },
    });
    raw.exec("UPDATE album SET visibility = 'public'");
    const after = await getAlbum(db, ALBUM);
    expect(after).toMatchObject({
      visibility: "public",
      count: 1,
      cover: { id: photoId("public", "ready") },
      // Its period too is of the shown photos only.
      first: "2026-10-07",
      last: "2026-10-07",
    });
    expect(JSON.stringify(after)).not.toContain(unlisted);
    expect(JSON.stringify(await listAlbums(db))).not.toContain(unlisted);
  });

  it("uses the chosen cover while it is in the album and shown", async () => {
    const { raw, db } = setup("public");
    raw.exec("UPDATE media SET visibility = 'public'");
    const cover = photoId("unlisted", "ready");
    raw
      .prepare("UPDATE album SET cover_media_id = ?")
      .run(photoRow(raw, cover));
    expect((await getAlbum(db, ALBUM))?.cover?.id).toBe(cover);
    raw
      .prepare("DELETE FROM album_media WHERE media_id = ?")
      .run(photoRow(raw, cover));
    expect((await getAlbum(db, ALBUM))?.cover?.id).toBe(
      photoId("private", "ready"),
    );
  });

  it("shows a video as a photo, and says that its cover is one", async () => {
    for (const [album, visibility, shown] of [
      ["public", "public", true],
      ["public", "unlisted", false],
      ["unlisted", "unlisted", true],
      ["unlisted", "private", false],
    ] as const) {
      const { raw, db } = setup(album);
      raw
        .prepare(
          `INSERT INTO media (id, public_id, file, platform, visibility, kind, duration_ms)
           VALUES (20, 'vdvdvdvdvd', '/clip.mp4', 'Real', ?, 'video', 1500)`,
        )
        .run(visibility);
      raw.exec("INSERT INTO album_media (album_id, media_id) VALUES (1, 20)");
      raw.exec("UPDATE album SET cover_media_id = 20");
      const got = (await getAlbum(db, ALBUM))!;
      const name = `${visibility} video in a ${album} album`;
      expect(
        got.photos.filter((p) => p.kind === "video").map((p) => p.duration_ms),
        name,
      ).toEqual(shown ? [1500] : []);
      expect(got.cover.kind, name).toBe(shown ? "video" : "image");
      if (!shown) expect(JSON.stringify(got)).not.toContain("vdvdvdvdvd");
      expect(JSON.stringify(await listAlbums(db)).includes("vdvdvdvdvd")).toBe(
        shown && album === "public",
      );
    }
  });

  it("projects its photos: no private tag, and only what the levels allow", async () => {
    const { raw, db } = setup("unlisted");
    raw.exec(`UPDATE media SET latitude = 22.5, longitude = 114.0,
      metadata_visibility = '{"taken_at":"month","camera":"hidden"}'`);
    const album = await getAlbum(db, ALBUM);
    for (const p of album!.photos) {
      expect(p).toMatchObject({
        file: null,
        path: null,
        name: null,
        camera: null,
        location: null,
        tags: [],
        timestamp: "2026-10-01T00:00:00+08:00",
      });
    }
    // The period says no more than the photos do.
    expect(album).toMatchObject({ first: "2026-10", last: "2026-10" });
    expect(JSON.stringify(album)).not.toContain("hidden-name");
  });

  it("is in the order of the time taken as public, a hidden time last", async () => {
    const { raw, db } = setup("public");
    raw.exec("UPDATE media SET visibility = 'public'");
    raw.exec(
      "DELETE FROM album_media WHERE media_id IN (SELECT id FROM media WHERE status <> 'ready' OR trashed_at IS NOT NULL)",
    );
    const [a, b, c] = VISIBILITIES.map((v) => photoId(v, "ready"));
    const ids = async () => (await getAlbum(db, ALBUM))!.photos.map((p) => p.id);
    expect(await ids()).toEqual([a, b, c]);
    // Where a photo whose time is hidden stands says nothing of its time.
    raw
      .prepare(
        `UPDATE media SET metadata_visibility = '{"taken_at":"hidden"}' WHERE public_id = ?`,
      )
      .run(a);
    expect(await ids()).toEqual([b, c, a]);
    // The owner's own order.
    raw.exec("UPDATE album SET sort = 'manual'");
    raw.exec("UPDATE album_media SET position = 100 - media_id");
    expect(await ids()).toEqual([c, b, a]);
  });
});

describe("listAlbums", () => {
  it("lists public albums only, and none with nothing to show", async () => {
    for (const visibility of VISIBILITIES) {
      const { raw, db } = setup(visibility);
      const list = await listAlbums(db);
      expect(list.map((a) => a.id)).toEqual(
        visibility === "public" ? [ALBUM] : [],
      );
      if (visibility !== "public") {
        expect(JSON.stringify(list)).not.toContain("Trip");
      }
      raw.exec("UPDATE media SET visibility = 'unlisted'");
      expect(await listAlbums(db)).toEqual([]);
    }
  });

  it("says of an album what its page says", async () => {
    const { raw, db } = setup("public");
    raw.exec("UPDATE media SET visibility = 'public'");
    const [listed] = await listAlbums(db);
    const { photos, visibility, ...page } = (await getAlbum(db, ALBUM))!;
    expect(visibility).toBe("public");
    expect(photos).toHaveLength(3);
    expect(listed).toEqual(page);
  });
});

describe("replaced_tag", () => {
  it("is given for a public album only", async () => {
    const { raw, db } = setup("public");
    raw.exec("UPDATE album SET replaced_tag = 'trip'");
    expect((await listAlbums(db))[0].replaced_tag).toBe("trip");
    raw.exec("UPDATE album SET visibility = 'unlisted'");
    expect(JSON.stringify(await getAlbum(db, ALBUM))).not.toContain('"trip"');
    expect(await listAlbums(db)).toEqual([]);
  });
});

describe("everywhere else", () => {
  it("nothing changes in the photo list, a photo or the cameras", async () => {
    const { raw, db } = setup("unlisted");
    const others = async () =>
      JSON.stringify([
        await listPublicMedia(db),
        await getMedia(db, photoId("public", "ready")),
        await getMedia(db, photoId("unlisted", "ready")),
        await listCameras(db),
      ]);
    const inAlbum = await others();
    expect(inAlbum).not.toContain(ALBUM);
    expect(inAlbum).not.toContain("Trip");
    raw.exec("DELETE FROM album");
    expect(await others()).toBe(inAlbum);
  });
});
