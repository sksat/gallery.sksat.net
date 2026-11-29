// Turning how photos are shown (migration 0022, media.rotation): 左に回転 /
// 右に回転 on the edit page and for the Files view's selection, each photo
// from its own rotation, with what each had for the undo
// (db-rotation.spec.ts, on the real schema). The original never changes;
// a trigger has the photo's resized copies made again, turned. Each write
// bumps the API's content version (it reports the size turned) in the
// same D1 batch.

import { rotationOf, type Rotation } from "@shared/resized/rotation";
import { contentVersionStatement } from "./last-good";
import { LIVE_PHOTO } from "./types";

/** A quarter turn left (-90) or right (90), or a half turn. */
export type Turn = -90 | 90 | 180;

export const TURNS: readonly Turn[] = [-90, 90, 180];

/** A photo's rotation before a turn. */
export type PreviousRotation = { id: number; rotation: Rotation };

/**
 * Turn the live photos `ids` by `by` degrees clockwise, each from its own
 * rotation. Returns what each had, read in the same batch as the update.
 */
export const rotatePhotos = async (
  db: D1Database,
  ids: readonly number[],
  by: Turn,
): Promise<PreviousRotation[]> => {
  if (ids.length === 0) return [];
  const json = JSON.stringify(ids);
  const [before] = await db.batch<{ id: number; rotation: number }>([
    db
      .prepare(
        `SELECT id, rotation FROM media
         WHERE id IN (SELECT value FROM json_each(?1)) AND ${LIVE_PHOTO}
         ORDER BY id`,
      )
      .bind(json),
    db
      .prepare(
        `UPDATE media SET rotation = (rotation + ?2 + 360) % 360,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id IN (SELECT value FROM json_each(?1)) AND ${LIVE_PHOTO}`,
      )
      .bind(json, by),
    contentVersionStatement(db),
  ]);
  return (before.results ?? []).map((r) => ({
    id: r.id,
    rotation: rotationOf(r.rotation),
  }));
};

/** Undo of rotatePhotos: each photo back to its rotation. */
export const restoreRotations = async (
  db: D1Database,
  previous: readonly PreviousRotation[],
): Promise<void> => {
  if (previous.length === 0) return;
  await db.batch([
    db
      .prepare(
        `UPDATE media SET
           rotation = (SELECT json_extract(value, '$[1]') FROM json_each(?1)
                       WHERE json_extract(value, '$[0]') = media.id),
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id IN (SELECT json_extract(value, '$[0]') FROM json_each(?1))`,
      )
      .bind(JSON.stringify(previous.map((p) => [p.id, p.rotation]))),
    contentVersionStatement(db),
  ]);
};
