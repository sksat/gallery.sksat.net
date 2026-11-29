-- How a photo is turned for display, in degrees clockwise: 0, 90, 180 or
-- 270, on top of the image as it already shows (its EXIF orientation
-- applied). For scans and photos whose orientation came out wrong. The
-- original in the bucket never changes; Image Transformations (`rotate`)
-- or the admin's browser turn the resized copies when they are made, and
-- the API reports the size turned (width and height swapped at 90 and
-- 270). Not a secret: anyone who sees the photo sees which way it is up.
-- (0017 and 0020 are taken by other changes in flight.)
--
-- Columns are added in place (no rebuild: the public_id triggers stay).
ALTER TABLE media ADD COLUMN rotation INTEGER NOT NULL DEFAULT 0
  CHECK (rotation IN (0, 90, 180, 270));

-- The copies are made again, turned (0018: their keys name the rotation,
-- so the old ones are never served for the new one, and are removed once
-- the new ones are stored).
CREATE TRIGGER media_resized_rotation_changed
AFTER UPDATE OF rotation ON media
WHEN NEW.rotation IS NOT OLD.rotation
BEGIN
  UPDATE media SET resized_at = NULL WHERE id = NEW.id;
END;
