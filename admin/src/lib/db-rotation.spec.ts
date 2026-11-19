import { describe, expect, it } from "vitest";
import { restoreRotations, rotatePhotos } from "./db-rotation";
import { migratedSqlite, sqliteD1 } from "./sqlite-d1";

const setup = () => {
  const raw = migratedSqlite();
  raw.exec(`
    INSERT INTO media (id, file, platform, public_id, resized_at) VALUES
      (1, '/a.png', 'Real', '2222222222', '2100-01-01T00:00:00.000Z'),
      (2, '/b.png', 'Real', '3333333333', '2100-01-01T00:00:00.000Z'),
      (3, '/c.png', 'Real', '4444444444', '2100-01-01T00:00:00.000Z');
    UPDATE media SET rotation = 270 WHERE id = 2;
    UPDATE media SET trashed_at = '2026-01-01T00:00:00Z' WHERE id = 3;
    UPDATE media SET resized_at = '2100-01-01T00:00:00.000Z';
  `);
  return { raw, db: sqliteD1(raw) };
};

type Raw = ReturnType<typeof setup>["raw"];

const rows = (raw: Raw) =>
  raw
    .prepare("SELECT id, rotation, resized_at FROM media ORDER BY id")
    .all() as { id: number; rotation: number; resized_at: string | null }[];

const originalOf = (raw: Raw, id: number) =>
  (
    raw
      .prepare(
        "SELECT id FROM media_file WHERE media_id = ? AND role = 'original'",
      )
      .get(id) as { id: number }
  ).id;

/** Each image's own rotation of photo `id`: [original, edit…]. */
const own = (raw: Raw, id: number) =>
  (
    raw
      .prepare(
        "SELECT rotation FROM media_file WHERE media_id = ? ORDER BY role = 'edit', id",
      )
      .all(id) as { rotation: number | null }[]
  ).map((r) => r.rotation);

const version = (raw: Raw) =>
  (
    raw
      .prepare("SELECT value FROM setting WHERE key = 'content_version'")
      .get() as { value: string } | undefined
  )?.value;

describe("rotatePhotos / restoreRotations", () => {
  it("turns each photo from its own rotation, and undoes it", async () => {
    const { raw, db } = setup();
    const v0 = version(raw);
    const previous = await rotatePhotos(db, [1, 2, 3], 90);
    // The trash is left alone.
    expect(previous).toEqual([
      { id: 1, fileId: originalOf(raw, 1), rotation: 0 },
      { id: 2, fileId: originalOf(raw, 2), rotation: 270 },
    ]);
    expect(rows(raw).map((r) => r.rotation)).toEqual([90, 0, 0]);
    // The copies are made again (0022's trigger), the API's answers too.
    expect(rows(raw).map((r) => r.resized_at)).toEqual([
      null,
      null,
      "2100-01-01T00:00:00.000Z",
    ]);
    const v1 = version(raw);
    expect(v1).not.toBe(v0);

    await restoreRotations(db, previous);
    expect(rows(raw).map((r) => r.rotation)).toEqual([0, 270, 0]);
    expect(version(raw)).not.toBe(v1);
  });

  it("turns left and by half", async () => {
    const { raw, db } = setup();
    await rotatePhotos(db, [1, 2], -90);
    expect(rows(raw).map((r) => r.rotation)).toEqual([270, 180, 0]);
    await rotatePhotos(db, [1, 2], 180);
    expect(rows(raw).map((r) => r.rotation)).toEqual([90, 0, 0]);
  });

  describe("with a retouched image (0023)", () => {
    /** Photo 1 with an edit (100), turned 90 while its original showed. */
    const withEdit = () => {
      const s = setup();
      s.raw.exec(`
        UPDATE media SET rotation = 90 WHERE id = 1;
        INSERT INTO media_file (id, media_id, role, object_key, source_file_id, status)
          SELECT 100, 1, 'edit', '/a_edit.jpg', id, 'ready' FROM media_file
          WHERE media_id = 1 AND role = 'original';`);
      return s;
    };
    const shown = (raw: Raw) => rows(raw)[0].rotation;
    const show = (raw: Raw, file: number | null) =>
      raw.exec(`UPDATE media SET active_file_id = ${file ?? "NULL"} WHERE id = 1`);

    it("shows the edit at the original's rotation until it is turned", () => {
      const { raw } = withEdit();
      show(raw, 100);
      expect(shown(raw)).toBe(90);
      expect(own(raw, 1)).toEqual([90, null]);
    });

    it("turns the shown edit alone; switching back and forth turns nothing", async () => {
      const { raw, db } = withEdit();
      show(raw, 100);
      const previous = await rotatePhotos(db, [1], 90);
      expect(previous).toEqual([{ id: 1, fileId: 100, rotation: null }]);
      expect(own(raw, 1)).toEqual([90, 180]);
      expect(shown(raw)).toBe(180);
      show(raw, null);
      expect(shown(raw)).toBe(90);
      show(raw, 100);
      expect(shown(raw)).toBe(180);
      // The undo of its first turn: it follows the original again.
      const v = version(raw);
      await restoreRotations(db, previous);
      expect(own(raw, 1)).toEqual([90, null]);
      expect(shown(raw)).toBe(90);
      expect(version(raw)).not.toBe(v);
    });

    it("turns the shown original alone; the edit that follows it goes with it", async () => {
      const { raw, db } = withEdit();
      const previous = await rotatePhotos(db, [1], -90);
      expect(own(raw, 1)).toEqual([0, null]);
      show(raw, 100);
      expect(shown(raw)).toBe(0);
      // Undone while the edit is shown: the original back, the edit with it.
      raw.exec("UPDATE media SET resized_at = '2100-01-01T00:00:00.000Z'");
      await restoreRotations(db, previous);
      expect(own(raw, 1)).toEqual([90, null]);
      expect(rows(raw)[0]).toMatchObject({ rotation: 90, resized_at: null });
    });

    it("leaves the shown image when the undo is of one no longer shown", async () => {
      const { raw, db } = withEdit();
      show(raw, 100);
      await rotatePhotos(db, [1], 90);
      const previous = await rotatePhotos(db, [1], 90);
      show(raw, null);
      raw.exec("UPDATE media SET resized_at = '2100-01-01T00:00:00.000Z'");
      await restoreRotations(db, previous);
      expect(own(raw, 1)).toEqual([90, 180]);
      // The original is shown, unchanged: its copies stay.
      expect(rows(raw)[0]).toMatchObject({
        rotation: 90,
        resized_at: "2100-01-01T00:00:00.000Z",
      });
    });

    it("never takes a file of another photo or an original to NULL", async () => {
      const { raw, db } = withEdit();
      await restoreRotations(db, [
        { id: 2, fileId: 100, rotation: 0 },
        { id: 1, fileId: originalOf(raw, 1), rotation: null },
      ]);
      expect(own(raw, 1)).toEqual([90, null]);
    });
  });

  it("leaves a video among the photos as it is (0025)", async () => {
    const { raw, db } = setup();
    raw.exec("UPDATE media SET kind = 'video' WHERE id = 2");
    const previous = await rotatePhotos(db, [1, 2], 90);
    expect(previous.map((p) => p.id)).toEqual([1]);
    expect(rows(raw).map((r) => r.rotation)).toEqual([90, 270, 0]);
    expect(rows(raw)[1].resized_at).not.toBeNull();
    expect(await rotatePhotos(db, [2], 90)).toEqual([]);
  });

  it("does nothing for no photo", async () => {
    const { db } = setup();
    expect(await rotatePhotos(db, [], 90)).toEqual([]);
    await restoreRotations(db, []);
  });
});
