import { component$ } from "@builder.io/qwik";

import { albumUrl, type AlbumSummary } from "./albums";
import { GRID_CANDIDATES, imageUrl, photoSize, srcSet } from "./images";

const S3_BASE = import.meta.env.VITE_S3_BASE_URL;
const IMAGE_BASE = import.meta.env.VITE_IMAGE_BASE_URL;

/** One album on the list page: the whole card links to it. */
export const AlbumCard = component$<{ album: AlbumSummary }>(({ album }) => (
  <li
    data-testid="album-card"
    class="relative overflow-hidden rounded border border-white/15 transition-colors hover:border-white/50"
  >
    <div class="aspect-[4/3] bg-white/5">
      <img
        src={imageUrl(S3_BASE, album.cover, IMAGE_BASE, "h480")}
        srcset={srcSet(S3_BASE, album.cover, IMAGE_BASE, GRID_CANDIDATES)}
        alt=""
        {...photoSize(album.cover)}
        loading="lazy"
        decoding="async"
        class="h-full w-full object-cover"
      />
    </div>
    <div class="flex flex-col gap-1 p-3 text-sm">
      {/* Plain <a>: see the note in components/layout/header.tsx. */}
      <a
        href={albumUrl(album.id)}
        class="line-clamp-2 text-base font-semibold text-[var(--color-text)] after:absolute after:inset-0 after:content-['']"
      >
        {album.title}
      </a>
      <span class="flex flex-wrap gap-x-3 opacity-70">
        {album.period && <span>{album.period}</span>}
        <span class="tabular-nums">{album.count} 枚</span>
      </span>
    </div>
  </li>
));
