-- Albums: chosen photos in an order, with a title, a description and a
-- cover. A photo can be in any number of them. (0017 is taken by another
-- change in flight, 0020 is unused.)
--
-- An album never widens what a photo shows: which of its photos are shown
-- at the album's own visibility is ALBUM_SHOWS (shared/album/album.ts),
-- which the API Worker applies.
--
-- album.public_id: its id on the public site (/album/<public_id>/), random
--   like a photo's (0003) and never changed, so an unlisted album cannot
--   be found by counting. The app makes it (src/lib/public-id.ts).
-- album.visibility: 'private' (admin only, the default), 'unlisted' (opens
--   by its URL, in no list) or 'public'.
-- album.sort: 'taken' (the time taken, oldest first: photos added later
--   take their place) or 'manual' (album_media.position, once the owner
--   moved a photo).
-- album.cover_media_id: the chosen cover; NULL, or a photo the album does
--   not show (removed from it, private, …): its first shown photo is used
--   instead. Kept when that photo is taken out, so putting it back brings
--   the cover back.
-- album.replaced_tag: a tag the album took the place of: links to
--   `/?tag=<name>` that were shared lead to the album while it is public.
--   Nothing in the UI sets it: it is written by hand (SQL) when such a tag
--   is turned into an album, and only for one that was public and on a
--   public photo, as the album's page gives the name away.
CREATE TABLE album (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id      TEXT NOT NULL UNIQUE
                 CHECK (length(public_id) = 10
                        AND public_id NOT GLOB '*[^23456789abcdefghjkmnpqrstuvwxyz]*'),
  title          TEXT NOT NULL
                 CHECK (length(title) BETWEEN 1 AND 200 AND title = trim(title)),
  description    TEXT CHECK (length(description) BETWEEN 1 AND 5000),
  visibility     TEXT NOT NULL DEFAULT 'private'
                 CHECK (visibility IN ('private', 'unlisted', 'public')),
  sort           TEXT NOT NULL DEFAULT 'taken'
                 CHECK (sort IN ('taken', 'manual')),
  cover_media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
  replaced_tag   TEXT CHECK (length(replaced_tag) BETWEEN 1 AND 200),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Once set, a public id never changes: shared URLs keep their album.
CREATE TRIGGER album_public_id_fixed
BEFORE UPDATE OF public_id ON album
WHEN NEW.public_id IS NOT OLD.public_id
BEGIN
  SELECT RAISE(ABORT, 'album.public_id cannot be changed');
END;

-- The photos of an album. position: its place while the album's sort is
--   'manual' (NULL: after the others, by the time taken). Deleting an
--   album removes only these rows; deleting a photo for good takes it out
--   of every album. A photo in the trash stays (it is not shown).
-- WITHOUT ROWID: an album's photos are one range of the primary key.
CREATE TABLE album_media (
  album_id INTEGER NOT NULL REFERENCES album(id) ON DELETE CASCADE,
  media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  position INTEGER,
  added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (album_id, media_id)
) WITHOUT ROWID;

-- The albums of a photo (its edit page), and the cascade from media.
CREATE INDEX idx_album_media_media ON album_media(media_id);
