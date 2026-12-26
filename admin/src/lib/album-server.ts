// Albums, as called from the browser outside a route's own actions
// (server$, like the sheets' loads): what an action on /media/ or /tag/
// changes there, the page does not show, so its loaders need not run
// again. The changes are db-album.ts; every input is checked here.
import { server$, z } from "@builder.io/qwik-city";
import { validateAlbumTitle, type AlbumUndo } from "./album";
import {
  addToAlbum,
  albumFromTag,
  createAlbum,
  listAlbumChoices,
  listPhotoAlbums,
  planTagAlbum,
  removeFromAlbum,
  undoAlbum,
  type AlbumChoice,
  type PhotoAlbum,
  type TagAlbumPlan,
} from "./db-album";
import { getDB } from "./env";
import { PUBLIC_ID_RE } from "./public-id";

const id = z.number().int().positive();
/** A selection's photos (the Files view lists at most as many). */
const ids = z.array(id).max(10_000);
const visibility = z.enum(["private", "unlisted", "public"]);
const sort = z.enum(["taken", "manual"]);
const rows = z
  .array(
    z.object({
      id,
      position: z.number().int().nullable(),
      addedAt: z.string().max(40),
    }),
  )
  .max(100_000);
const title = z.string().min(1).max(200);
const description = z.string().min(1).max(5000).nullable();

const edit = z.object({
  title: title.optional(),
  description: description.optional(),
  visibility: visibility.optional(),
  coverId: id.nullable().optional(),
});
const at = z.string().max(40);

/** What a change returned (AlbumUndo), sent back to undo it. */
export const albumUndoSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("add"), albumId: id, ids }),
  z.object({ kind: z.literal("remove"), albumId: id, rows }),
  z.object({ kind: z.literal("create"), albumId: id, at }),
  z.object({
    kind: z.literal("delete"),
    album: z.object({
      id,
      publicId: z.string().regex(PUBLIC_ID_RE),
      title,
      description,
      visibility,
      sort,
      coverId: id.nullable(),
      replacedTag: z.string().max(200).nullable(),
      createdAt: z.string().max(40),
      photos: rows,
    }),
  }),
  z.object({
    kind: z.literal("order"),
    albumId: id,
    at,
    sort,
    positions: z.array(z.tuple([id, z.number().int().nullable()])).max(100_000),
  }),
  z.object({
    kind: z.literal("edit"),
    albumId: id,
    before: edit,
    after: edit,
  }),
  z.object({
    kind: z.literal("from-tag"),
    albumId: id,
    at,
    tag: z.object({
      name: z.string().min(1).max(200),
      public: z.boolean(),
      row: z
        .object({
          id,
          createdAt: z.string().max(40),
        })
        .nullable(),
      photos: z.array(z.tuple([id, z.number().int().min(0)])).max(100_000),
    }),
  }),
]);

/** The albums to add photos to, and how many of the photos each has. */
export const loadAlbumChoices = server$(async function (
  photos: number[],
): Promise<AlbumChoice[]> {
  return listAlbumChoices(getDB(this.platform), ids.parse(photos));
});

export type AlbumTarget =
  | { albumId: number }
  /** A new album with this title. */
  | { title: string };

export type AlbumAdded =
  | { ok: true; albumId: number; title: string; added: number; undo: AlbumUndo }
  | { ok: false; error: string };

/** Put photos into an album, or into a new one. */
export const addPhotosToAlbum = server$(async function (
  target: AlbumTarget,
  photos: number[],
): Promise<AlbumAdded> {
  const db = getDB(this.platform);
  const picked = ids.parse(photos);
  if ("title" in target) {
    const v = validateAlbumTitle(String(target.title));
    if (!v.ok) return v;
    const r = await createAlbum(db, { title: v.value, ids: picked });
    return {
      ok: true,
      albumId: r.id,
      title: v.value,
      added: r.added,
      undo: r.undo,
    };
  }
  const albumId = id.parse(target.albumId);
  const r = await addToAlbum(db, albumId, picked);
  if (!r) return { ok: false, error: "アルバムがありません" };
  return {
    ok: true,
    albumId,
    title: r.title,
    added: r.added.length,
    undo: { kind: "add", albumId, ids: r.added },
  };
});

export const undoAlbumChange = server$(async function (
  undo: AlbumUndo,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return undoAlbum(getDB(this.platform), albumUndoSchema.parse(undo));
});

const tagName = z.string().min(1).max(200);

export const loadTagAlbumPlan = server$(async function (
  tag: string,
): Promise<TagAlbumPlan> {
  return planTagAlbum(getDB(this.platform), tagName.parse(tag));
});

export const makeAlbumFromTag = server$(async function (tag: string) {
  return albumFromTag(getDB(this.platform), tagName.parse(tag));
});

export const loadPhotoAlbums = server$(async function (
  photo: number,
): Promise<PhotoAlbum[]> {
  return listPhotoAlbums(getDB(this.platform), id.parse(photo));
});

/** Take a photo out of an album (its edit page). */
export const removePhotoFromAlbum = server$(async function (
  albumId: number,
  photo: number,
): Promise<AlbumUndo> {
  const album = id.parse(albumId);
  const rows = await removeFromAlbum(getDB(this.platform), album, [
    id.parse(photo),
  ]);
  return { kind: "remove", albumId: album, rows };
});
