import type { RequestHandler } from "@builder.io/qwik-city";
import {
  isCardPresetName,
  isResizedPreset,
  RESIZED_SAME_AS,
  resizedKey,
} from "@shared/resized/resized";
import type { Rotation } from "@shared/resized/rotation";
import { getAdminImages, getDB, getMediaCache, getImageBase } from "~/lib/env";
import { THUMB_EXACT, THUMB_FILE } from "~/lib/images";
import { fileSource, imageSource, type ImageSource } from "~/lib/media-file";
import { thumbHeaders } from "~/lib/thumb-response";
import { mediaKindOfPath } from "~/lib/validate";
import { POSTER_PREFIX } from "~/lib/video";

// GET /thumb/<preset>/<file…>: a resized thumbnail of any photo or camera
// picture, private ones included, for the admin's own pages.
//
// Like every admin route it is behind Cloudflare Access and plugin@access.
// A photo's image is its resized copy from the MEDIA_CACHE bucket when it has
// been made (src/lib/resized.ts), read here directly; else it comes from
// the image Worker's AdminImage entrypoint (service binding IMAGES), which
// checks the preset and path itself and verifies the Access JWT passed on
// here, so the binding alone is not enough. The response is for this
// browser only: never cached by shared caches.
export const onGet: RequestHandler = async ({
  params,
  request,
  platform,
  send,
  url,
}) => {
  const images = getAdminImages(platform);
  const copies = getMediaCache(platform);
  if (!copies && (!images || getImageBase(platform) === null)) {
    send(new Response("Not Found", { status: 404 }));
    return;
  }
  let upstream: Response;
  let stored: Response | null = null;
  /**
   * A video's poster, which the edit page can replace: the thumbnail URL
   * (the video's own file) stays the same, so it is kept a minute only.
   */
  let poster = false;
  try {
    // A photo's image is resized from the file it shows (or that file's
    // display copy), whose key the pages do not link: one indexed lookup.
    // ?exact: a camera picture, resized as it is. ?file: one file of a
    // photo as itself, turned its own way (its copies, when it was the
    // shown one, are under the same keys).
    const file = `/${params.file}`;
    const source: ImageSource = url.searchParams.has(THUMB_EXACT)
      ? { storage: "b2", key: file, publicId: null, rotation: 0 }
      : url.searchParams.has(THUMB_FILE)
        ? await fileSource(getDB(platform), file)
        : await imageSource(getDB(platform), file);
    // Turned for display (0022) by the rotation read here; the page's `?r`
    // only keeps the browser's copy from before a turn from being shown.
    // A video without a poster: its original is never resized.
    if (mediaKindOfPath(source.key) === "video") {
      send(new Response("Not Found", { status: 404 }));
      return;
    }
    poster = source.key.startsWith(POSTER_PREFIX);
    stored =
      copies && source.publicId
        ? await storedThumb(
            copies,
            source.publicId,
            source.key,
            params.preset,
            source.rotation,
          )
        : null;
    if (stored) {
      upstream = stored;
    } else if (
      // A card is only ever stored (the Worker's AdminImage has none).
      isCardPresetName(params.preset) ||
      !images ||
      getImageBase(platform) === null ||
      source.storage !== "b2"
    ) {
      send(new Response("Not Found", { status: 404 }));
      return;
    } else {
      upstream = await images.image(
        request.headers.get("cf-access-jwt-assertion"),
        source.key,
        params.preset,
        request.headers.get("accept"),
        // (An image Worker from before 0022 takes no rotation: unturned.)
        source.rotation,
      );
    }
  } catch (err) {
    console.error("/thumb: file lookup or image call failed:", err);
    send(new Response("Service unavailable", { status: 503 }));
    return;
  }
  // A large preset whose resize failed may come back as the photo's file
  // itself (X-Image-Fallback), which is shown as it is. A stored copy
  // keeps its ETag.
  const headers = thumbHeaders(upstream, { poster });
  const etag = stored ? upstream.headers.get("etag") : null;
  if (upstream.ok && etag) headers.set("ETag", etag);
  send(
    new Response(upstream.ok ? upstream.body : null, {
      status: upstream.status,
      headers,
    }),
  );
};

/**
 * A photo's resized copy or card at `preset` (following a copy stored as
 * another preset's image), or null when it has not been made. A card is
 * shown as stored, whatever its caption: this is the admin's own view.
 */
const storedThumb = async (
  copies: R2Bucket,
  publicId: string,
  source: string,
  preset: string,
  rotation: Rotation,
): Promise<Response | null> => {
  if (!isResizedPreset(preset) && !isCardPresetName(preset)) return null;
  let object = await copies.get(resizedKey(publicId, source, preset, rotation));
  const same = object?.customMetadata?.[RESIZED_SAME_AS];
  if (object && same !== undefined) {
    await object.body.cancel();
    object = isResizedPreset(same)
      ? await copies.get(resizedKey(publicId, source, same, rotation))
      : null;
  }
  if (!object || object.size === 0) {
    await object?.body.cancel();
    return null;
  }
  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType ?? "image/webp",
      ETag: object.httpEtag,
    },
  });
};
