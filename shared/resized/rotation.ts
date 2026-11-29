// How a photo is turned for display (admin migration 0022, media.rotation):
// degrees clockwise on top of the image as it already shows (its EXIF
// orientation applied). Used by the API Worker (the size it reports), the
// image Worker (Image Transformations' `rotate`, the copies' keys), the
// gallery (image URLs) and the admin (editing it, its browser maker).
// Plain TS.

export const ROTATIONS = [0, 90, 180, 270] as const;
export type Rotation = (typeof ROTATIONS)[number];

export const isRotation = (v: unknown): v is Rotation =>
  (ROTATIONS as readonly unknown[]).includes(v);

/** A stored or passed rotation; anything else (NULL, an old row) is 0. */
export const rotationOf = (v: unknown): Rotation => (isRotation(v) ? v : 0);

/** `r` turned a further `by` degrees (±90, 180), kept in 0–270. */
export const rotateBy = (r: Rotation, by: number): Rotation =>
  rotationOf((((r + by) % 360) + 360) % 360);

/** Whether `r` turns the image a quarter (width and height swap). */
export const isQuarterTurn = (r: Rotation): boolean => r === 90 || r === 270;

/** `width` x `height` as shown turned by `r`. */
export const rotatedSize = <T extends number | null>(
  width: T,
  height: T,
  r: Rotation,
): { width: T; height: T } =>
  isQuarterTurn(r) ? { width: height, height: width } : { width, height };
