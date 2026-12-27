import { ALBUM_LIST_HREF, albumParam } from "~/components/gallery/albums";
import { CALENDAR_HREF } from "~/components/gallery/calendar";
import { CAMERA_LIST_HREF } from "~/components/gallery/cameras";
import { galleryStateFromUrl } from "~/components/gallery/logic";
import { MAP_HREF } from "~/components/map/places";

export const HOME_HREF = "/";

/** The site's places, with 24×24 stroke icons. */
export const PLACES = [
  {
    href: HOME_HREF,
    label: "写真",
    icon: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01",
  },
  {
    href: ALBUM_LIST_HREF,
    label: "アルバム",
    // A photo in front of another.
    icon: "M4 8h13v12H4zM8 8V4h12v12h-3M4 17l4-4 3 3 2-2 4 4",
  },
  {
    href: CALENDAR_HREF,
    label: "カレンダー",
    icon: "M5 5h14v15H5zM5 10h14M9 3v4M15 3v4",
  },
  {
    href: MAP_HREF,
    label: "地図",
    // A map pin.
    icon: "M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  },
  {
    href: CAMERA_LIST_HREF,
    label: "カメラ",
    icon: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  },
];

/**
 * The place a page belongs to: its path's, else that of the list it shows
 * (an album's photo, a date from the calendar), else the photos.
 */
export const sectionOf = (url: URL): string => {
  const place = PLACES.find(
    ({ href }) => href !== HOME_HREF && url.pathname.startsWith(href),
  );
  if (place) return place.href;
  if (albumParam(url.searchParams) !== null) return ALBUM_LIST_HREF;
  if (galleryStateFromUrl(url).date !== null) return CALENDAR_HREF;
  return HOME_HREF;
};
