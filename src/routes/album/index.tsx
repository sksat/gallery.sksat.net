import { component$ } from "@builder.io/qwik";
import { routeLoader$, type DocumentHead } from "@builder.io/qwik-city";

import { AlbumCard } from "~/components/gallery/album-card";
import type { AlbumSummary } from "~/components/gallery/albums";
import { TopLine } from "~/components/layout/site-nav";
import { albumListOgp, ogpHead, type Ogp } from "~/components/ogp";
import { loadAlbums, UNAVAILABLE } from "~/lib/api";
import { useGalleryIndex } from "../layout";

type AlbumList = { albums: AlbumSummary[]; ogp: Ogp };

/** Every public album with a photo to show, the latest first. */
export const useAlbumList = routeLoader$<AlbumList>(async (event) => {
  let albums: AlbumSummary[];
  try {
    albums = await loadAlbums(event);
  } catch (error) {
    console.error("Failed to load the albums:", error);
    throw event.error(503, UNAVAILABLE);
  }
  const { media } = await event.resolveValue(useGalleryIndex);
  return {
    albums,
    ogp: albumListOgp(
      {
        s3Base: import.meta.env.VITE_S3_BASE_URL,
        imageBase: import.meta.env.VITE_IMAGE_BASE_URL,
      },
      media,
    ),
  };
});

export default component$(() => {
  const list = useAlbumList();
  return (
    <div class="px-2 py-3 sm:px-3">
      <TopLine />
      <h1 class="mb-4 px-1 text-2xl font-semibold tracking-tight sm:text-3xl">
        アルバム
      </h1>
      {list.value.albums.length === 0 ? (
        <p class="px-1 opacity-80">アルバムはまだありません。</p>
      ) : (
        <ul class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {list.value.albums.map((album) => (
            <AlbumCard key={album.id} album={album} />
          ))}
        </ul>
      )}
    </div>
  );
});

export const head: DocumentHead = ({ resolveValue }) =>
  ogpHead(resolveValue(useAlbumList).ogp);
