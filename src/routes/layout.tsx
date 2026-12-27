import { component$, Slot, useStyles$ } from "@builder.io/qwik";
import { routeLoader$, type RequestHandler } from "@builder.io/qwik-city";

import Header from "~/components/layout/header";
import Footer from "~/components/layout/footer";
import { SiteNav } from "~/components/layout/site-nav";
import type { CameraJSON, MediaInfoJSON } from "~/components/gallery/types";
import { loadCameras, loadMedia, UNAVAILABLE } from "~/lib/api";

import styles from "./styles.css?inline";

export type GalleryIndex = {
  /** Public photos only: unlisted ones never appear in lists. */
  media: MediaInfoJSON[];
  /** Cameras that have a public photo. */
  cameras: CameraJSON[];
};

/**
 * The photo and camera lists from the API Worker, shared by every page (the
 * gallery, camera pages and the camera list). A 503 rather than an empty
 * gallery when the API fails: responses may be served stale for a week, and
 * that must not pin an outage as "no photos". (While D1 is down the API
 * answers from its last-good copies, so this is only when it has none.)
 */
export const useGalleryIndex = routeLoader$<GalleryIndex>(async (event) => {
  try {
    const [media, cameras] = await Promise.all([
      loadMedia(event),
      loadCameras(event),
    ]);
    return { media, cameras };
  } catch (error) {
    console.error("Failed to load the photo index:", error);
    throw event.error(503, UNAVAILABLE);
  }
});

export const onGet: RequestHandler = async ({ cacheControl }) => {
  // Control caching for this request for best performance and to reduce hosting costs:
  // https://qwik.builder.io/docs/caching/
  cacheControl({
    // Always serve a cached response by default, up to a week stale
    staleWhileRevalidate: 60 * 60 * 24 * 7,
    // Max once every 5 seconds, revalidate on the server to get a fresh version of this page
    maxAge: 5,
  });
};

export default component$(() => {
  useStyles$(styles);
  return (
    <>
      <Header />
      {/* `relative`: the menu's button is at the top left under the header. */}
      <div class="relative">
        <SiteNav />
        <main>
          <Slot />
        </main>
      </div>
      <Footer />
    </>
  );
});
