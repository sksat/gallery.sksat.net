// How the slideshow (slideshow-view.tsx) shows a photo, as plain values.
import { photoInfo } from "./photo-info";
import type { MediaInfo } from "./types";

/** How long each photo stays, its fade in included. */
export const SLIDE_MS = 10_000;

/** The most of a photo that may be cut off to fill the screen with it. */
const MAX_CROP = 0.12;

export type Size = { width: number; height: number };

/**
 * Whether a photo fills the screen: only when little of it is cut off (16:9
 * on a 16:10 screen). Else it is shown whole.
 */
export const fillsScreen = (photo: Size, screen: Size): boolean => {
  const a = photo.width / photo.height;
  const s = screen.width / screen.height;
  return 1 - Math.min(a / s, s / a) <= MAX_CROP;
};

/** How wide a photo is drawn, in CSS px (its size unknown: the screen's). */
export const drawnWidth = (photo: Partial<Size>, screen: Size): number => {
  if (!photo.width || !photo.height) return screen.width;
  const byHeight = (screen.height * photo.width) / photo.height;
  return fillsScreen({ width: photo.width, height: photo.height }, screen)
    ? Math.max(screen.width, byHeight)
    : Math.min(screen.width, byHeight);
};

/** The line under a photo: when, and in which world or with what camera. */
export const captionOf = (photo: MediaInfo): string[] => {
  const info = photoInfo(photo);
  return [photo.takenText, info.world?.name ?? info.camera?.label].filter(
    (s): s is string => typeof s === "string" && s !== "",
  );
};
