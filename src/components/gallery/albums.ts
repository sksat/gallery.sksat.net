// Albums (/album/ and /album/<id>/): what the API gives, their URLs, and
// where links to a tag that became an album lead.
import { formatPeriod } from "@shared/album/album";
import { parseDateKey } from "@shared/calendar/calendar";
import type { ImageSource } from "./images";
import { mediaTags, parseTagFilter, serializeTagFilter } from "./tags";
import type { TagFilter } from "./tags";
import {
  parseMediaItem,
  parseMediaList,
  PUBLIC_ID_RE,
  type MediaIndex,
  type MediaInfoJSON,
} from "./types";

/** The album list page. */
export const ALBUM_LIST_HREF = "/album/";

/** One album of the list (workers/api AlbumSummaryJSON). */
export type AlbumSummary = {
  id: string;
  title: string;
  description: string | null;
  count: number;
  /** 「2026年10月1日〜5日」, of its photos' public dates. */
  period: string | null;
  cover: Exclude<ImageSource, string>;
  /** The public tag it took the place of (replacedTagUrl). */
  replacedTag: string | null;
};

/** One album with its photos, in its order. */
export type Album = AlbumSummary & {
  /** Opened by its URL only: nothing else may name it. */
  unlisted: boolean;
  photos: MediaInfoJSON[];
};

const str = (v: unknown): string | null =>
  typeof v === "string" && v !== "" ? v : null;

const dateKey = (v: unknown): string | null =>
  typeof v === "string" && parseDateKey(v) ? v : null;

const parseSummary = (v: unknown): AlbumSummary | null => {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const title = str(o.title);
  const cover = o.cover as Record<string, unknown> | null | undefined;
  if (
    typeof o.id !== "string" ||
    !PUBLIC_ID_RE.test(o.id) ||
    title === null ||
    typeof cover !== "object" ||
    cover === null
  ) {
    return null;
  }
  // Checked like any photo's: its id and file go into URLs.
  const photo = parseMediaItem({ ...cover, platform: "-" });
  if (!photo) return null;
  const { id, file, width, height, rotation } = photo;
  return {
    id: o.id,
    title,
    description: str(o.description),
    count:
      typeof o.count === "number" && Number.isInteger(o.count) ? o.count : 0,
    period: formatPeriod(dateKey(o.first), dateKey(o.last)),
    cover: { id, file, width, height, ...(rotation ? { rotation } : {}) },
    replacedTag: str(o.replaced_tag),
  };
};

/** The albums of an API list; malformed ones are dropped. */
export const parseAlbumList = (data: unknown): AlbumSummary[] =>
  Array.isArray(data)
    ? data.flatMap((v) => {
        const a = parseSummary(v);
        return a ? [a] : [];
      })
    : [];

/**
 * One album from the API, or null if it is malformed. One that does not
 * say it is public is taken as unlisted: named nowhere.
 */
export const parseAlbum = (v: unknown): Album | null => {
  const summary = parseSummary(v);
  if (!summary) return null;
  const { visibility, photos } = v as Record<string, unknown>;
  return {
    ...summary,
    unlisted: visibility !== "public",
    photos: parseMediaList(photos),
  };
};

const withQuery = (path: string, params: URLSearchParams) => {
  const query = params.toString();
  return query === "" ? path : `${path}?${query}`;
};

const filterParams = (
  album: string | null,
  filter: TagFilter,
  camera: string | null,
): URLSearchParams => {
  const params = new URLSearchParams();
  if (album !== null) params.set("album", album);
  if (camera !== null) params.set("camera", camera);
  for (const [key, value] of new URLSearchParams(serializeTagFilter(filter)))
    params.append(key, value);
  return params;
};

const NO_FILTER: TagFilter = { tags: [], mode: "and" };

/** An album's page, `/album/<id>/`, with its filters in the query. */
export const albumUrl = (
  id: string,
  filter: TagFilter = NO_FILTER,
  camera: string | null = null,
): string => withQuery(`/album/${id}/`, filterParams(null, filter, camera));

const photoPath =
  (suffix: string) =>
  (
    photoId: string,
    album: Pick<Album, "id" | "unlisted">,
    filter: TagFilter = NO_FILTER,
    camera: string | null = null,
  ): string => {
    const path = `/photo/${photoId}/${suffix}`;
    // The URL of a photo of an unlisted album is the photo's own: copied
    // from the address bar, or kept in a log, it must not give the album
    // away. (The open page still knows its album; a reload does not.)
    return album.unlisted
      ? path
      : withQuery(path, filterParams(album.id, filter, camera));
  };

/** A photo open over its album: `/photo/<photo>/?album=<id>`. */
export const albumPhotoUrl = photoPath("");

/** The photo's detail page within the album. */
export const albumPhotoDetailUrl = photoPath("detail/");

/** The album of an `/album/<id>/` path, if any. */
export const albumIdFromPath = (pathname: string): string | null => {
  const match = /^\/album\/([^/]+)\/?$/.exec(pathname);
  return match && PUBLIC_ID_RE.test(match[1]) ? match[1] : null;
};

/** `?album=` of a photo's URL: the album it is open over. */
export const albumParam = (params: URLSearchParams): string | null => {
  const id = params.get("album");
  return id !== null && PUBLIC_ID_RE.test(id) ? id : null;
};

/** The tags of a URL's filter that no listed photo has. */
export const goneTags = (params: URLSearchParams, media: MediaIndex) => {
  const { tags } = parseTagFilter(params);
  if (tags.length === 0) return [];
  const known = new Set(media.flatMap(mediaTags));
  return tags.filter((t) => !known.has(t));
};

/**
 * Where a link to a tag leads once the tag became an album (「アルバムに
 * する」 in the admin): the album with the rest of the link's filter
 * (`/?tag=旅行&tag=film` → `/album/<id>/?tag=film`), and for a photo opened
 * from that list, the photo in the album. Null when there is nothing to
 * follow: the tag is on a photo (again), no public album took its place,
 * or the filter was "any of these tags", which an album cannot stand for.
 * Its sort order and date are left out: an album has its own order.
 */
export const replacedTagUrl = (
  url: Pick<URL, "pathname" | "searchParams">,
  albums: readonly Pick<AlbumSummary, "id" | "replacedTag">[],
  media: MediaIndex,
): string | null => {
  const filter = parseTagFilter(url.searchParams);
  if (filter.mode === "or" && filter.tags.length > 1) return null;
  for (const tag of goneTags(url.searchParams, media)) {
    const album = albums.find((a) => a.replacedTag === tag);
    if (!album) continue;
    const rest = { ...filter, tags: filter.tags.filter((t) => t !== tag) };
    const camera = url.searchParams.get("camera") || null;
    return url.pathname === "/"
      ? albumUrl(album.id, rest, camera)
      : withQuery(url.pathname, filterParams(album.id, rest, camera));
  }
  return null;
};
