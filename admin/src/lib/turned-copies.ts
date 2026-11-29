// After photos are turned (db-rotation.ts), the first few get their turned
// copies at once, from the image Worker (AdminImage.makeCopies, as after
// an upload), so the public site serves stored copies again soon instead
// of asking Image Transformations per request; the rest wait for its cron
// (a few photos every 5 minutes) or the admin's browser maker.

import { getAdminImages } from "./env";

/** Photos whose copies are asked for at once (each is its own call). */
export const TURNED_NOW = 3;

export const makeTurnedCopies = async (
  platform: unknown,
  request: Request,
  ids: readonly number[],
): Promise<void> => {
  const images = getAdminImages(platform as never);
  if (!images || ids.length === 0) return;
  const jwt = request.headers.get("cf-access-jwt-assertion");
  const made = Promise.all(
    ids.slice(0, TURNED_NOW).map((id) =>
      images
        .makeCopies(jwt, id)
        .then((r) => {
          if (!r.ok) console.error(`makeCopies ${id}: ${r.status}`);
        })
        .catch((err: unknown) =>
          console.error(`makeCopies ${id} failed:`, err),
        ),
    ),
  );
  // After the answer, when the platform can wait for it.
  const ctx = (platform as { ctx?: ExecutionContext } | null)?.ctx;
  if (ctx) ctx.waitUntil(made);
  else await made;
};
