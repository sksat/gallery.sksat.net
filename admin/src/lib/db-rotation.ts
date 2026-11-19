// Turning how photos are shown (migration 0022, media.rotation): 左に回転 /
// 右に回転 on the edit page and for the Files view's selection, each photo
// from its own rotation, with what each had for the undo
// (db-rotation.spec.ts, on the real schema). The original never changes;
// a trigger has the photo's resized copies made again, turned. Each write
// bumps the API's content version (it reports the size turned) in the
// same D1 batch.
//
// A turn turns the image the photo shows (0023: each image has its own
// rotation, a retouched one following the original's until it is turned
// itself). It writes media.rotation, and 0023's triggers keep that image's
// own rotation the same; the undo writes that image's rotation back, NULL
// included, and the triggers bring media.rotation along.

import { rotationOf, type Rotation } from "@shared/resized/rotation";
import { contentVersionStatement } from "./last-good";
import { LIVE_PHOTO } from "./types";

/** A quarter turn left (-90) or right (90), or a half turn. */
export type Turn = -90 | 90 | 180;

export const TURNS: readonly Turn[] = [-90, 90, 180];

/**
 * A photo before a turn: the image it showed (media_file.id) and that
 * image's own rotation (null: a retouched image following the original).
 */
export type PreviousRotation = {
  id: number;
  fileId: number;
  rotation: Rotation | null;
};

/**
 * Turn the live photos `ids` by `by` degrees clockwise, each from its own
 * rotation. Returns what each had, read in the same batch as the update.
 * A video (0025) is left as it is: it plays from a copy of its file, which
 * no rotation here would turn.
 */
export const rotatePhotos = async (
  db: D1Database,
  ids: readonly number[],
  by: Turn,
): Promise<PreviousRotation[]> => {
  if (ids.length === 0) return [];
  const json = JSON.stringify(ids);
  const [before] = await db.batch<{
    id: number;
    file_id: number;
    rotation: number | null;
  }>([
    db
      .prepare(
        `SELECT p.id, f.id AS file_id, f.rotation
         FROM (SELECT id, active_file_id FROM media
               WHERE id IN (SELECT value FROM json_each(?1)) AND ${LIVE_PHOTO}
                 AND kind = 'image') p
         JOIN media_file f ON f.id = COALESCE(p.active_file_id,
           (SELECT o.id FROM media_file o
            WHERE o.media_id = p.id AND o.role = 'original'))
         ORDER BY p.id`,
      )
      .bind(json),
    db
      .prepare(
        `UPDATE media SET rotation = (rotation + ?2 + 360) % 360,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id IN (SELECT value FROM json_each(?1)) AND ${LIVE_PHOTO}
           AND kind = 'image'`,
      )
      .bind(json, by),
    contentVersionStatement(db),
  ]);
  return (before.results ?? []).map((r) => ({
    id: r.id,
    fileId: r.file_id,
    rotation: r.rotation === null ? null : rotationOf(r.rotation),
  }));
};

/**
 * Undo of rotatePhotos: each image back to its own rotation (also when
 * the photo shows another one by now).
 */
export const restoreRotations = async (
  db: D1Database,
  previous: readonly PreviousRotation[],
): Promise<void> => {
  if (previous.length === 0) return;
  // One statement per rotation (at most five), each reading its lists
  // once: a file only of the photo it was given with (`<photo>:<file>`),
  // and an original never to NULL (only an edit follows another).
  const byRotation = new Map<Rotation | null, PreviousRotation[]>();
  for (const p of previous) {
    byRotation.set(p.rotation, [...(byRotation.get(p.rotation) ?? []), p]);
  }
  await db.batch([
    ...[...byRotation].map(([rotation, group]) =>
      db
        .prepare(
          `UPDATE media_file SET rotation = ?3
           WHERE id IN (SELECT value FROM json_each(?1))
             AND (media_id || ':' || id) IN (SELECT value FROM json_each(?2))
             AND role IN ('original', 'edit')
             AND (?3 IS NOT NULL OR role = 'edit')`,
        )
        .bind(
          JSON.stringify(group.map((p) => p.fileId)),
          JSON.stringify(group.map((p) => `${p.id}:${p.fileId}`)),
          rotation,
        ),
    ),
    db
      .prepare(
        `UPDATE media SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id IN (SELECT value FROM json_each(?1))`,
      )
      .bind(JSON.stringify(previous.map((p) => p.id))),
    contentVersionStatement(db),
  ]);
};
