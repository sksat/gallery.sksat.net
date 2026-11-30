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
      { id: 1, rotation: 0 },
      { id: 2, rotation: 270 },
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

  it("does nothing for no photo", async () => {
    const { db } = setup();
    expect(await rotatePhotos(db, [], 90)).toEqual([]);
    await restoreRotations(db, []);
  });
});
