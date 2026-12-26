import { component$ } from "@builder.io/qwik";
import type { DocumentHead } from "@builder.io/qwik-city";

import { PhotoDetail } from "~/components/gallery/photo-detail";
import { photoHead, usePhotoAlbum, usePhotoPage } from "../layout";

// The photo's detail page; the list it was opened from (tags, sort,
// camera, date, or a public album) is read from the query.
export default component$(() => {
  const page = usePhotoPage();
  const album = usePhotoAlbum();
  return (
    <PhotoDetail photo={page.value.photo} album={album.value ?? undefined} />
  );
});

export const head: DocumentHead = photoHead;
