import { component$ } from "@builder.io/qwik";
import { routeLoader$, type DocumentHead } from "@builder.io/qwik-city";

import type { Album } from "~/components/gallery/albums";
import Gallery from "~/components/gallery/gallery";
import { PUBLIC_ID_RE } from "~/components/gallery/types";
import { albumOgp, ogpHead, type Ogp } from "~/components/ogp";
import { loadAlbum, UNAVAILABLE } from "~/lib/api";

type AlbumPage = { album: Album; ogp: Ogp };

/**
 * A public album, or an unlisted one (by its URL only). One 404 for a
 * private album, an album with nothing to show and an unknown id: which of
 * them it is, is not for a visitor to know.
 */
export const useAlbumPage = routeLoader$<AlbumPage>(async (event) => {
  const id = event.params.albumId;
  let album: Album | null = null;
  try {
    if (PUBLIC_ID_RE.test(id)) album = await loadAlbum(event, id);
  } catch (error) {
    console.error("Failed to load the album:", error);
    throw event.error(503, UNAVAILABLE);
  }
  if (album === null) {
    throw event.error(404, "Album not found");
  }
  if (album.unlisted) {
    // Kept nowhere (the layout lets pages be shown stale for a week), so
    // a change to public drops its unlisted photos at once; and no page
    // opened from it learns its URL.
    event.headers.set("Cache-Control", "private, no-store");
    event.headers.set("Referrer-Policy", "no-referrer");
  }
  return {
    album,
    ogp: albumOgp(
      {
        s3Base: import.meta.env.VITE_S3_BASE_URL,
        imageBase: import.meta.env.VITE_IMAGE_BASE_URL,
      },
      album,
    ),
  };
});

export default component$(() => {
  const page = useAlbumPage();
  return <Gallery album={page.value.album} />;
});

export const head: DocumentHead = ({ resolveValue, url }) => {
  const { album, ogp } = resolveValue(useAlbumPage);
  const base = ogpHead(ogp);
  return {
    ...base,
    meta: album.unlisted
      ? [...base.meta, { name: "robots", content: "noindex" }]
      : base.meta,
    links: [{ rel: "canonical", href: `${url.origin}/album/${album.id}/` }],
  };
};
