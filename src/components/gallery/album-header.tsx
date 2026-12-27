import type { QRL } from "@builder.io/qwik";

import { BackLink } from "../layout/back-link";
import { ALBUM_LIST_HREF, type AlbumSummary } from "./albums";
import { SlideshowButton } from "./slideshow-button";

interface AlbumHeaderProps {
  album: AlbumSummary;
  /** Its photos shown now, and all of them. */
  shown: number;
  total: number;
  /** Play the photos shown. */
  onSlideshow$: QRL<() => void>;
}

/**
 * Above the gallery when it shows one album (/album/<id>/). An inline
 * component: as a component$, Qwik (1.20) can stop updating the count
 * (see filter-chip.tsx).
 */
export const AlbumHeader = ({
  album,
  shown,
  total,
  onSlideshow$,
}: AlbumHeaderProps) => (
  <div class="mb-4 px-1">
    <BackLink href={ALBUM_LIST_HREF} label="アルバム" />
    <h1
      data-testid="album-title"
      class="mt-1 text-2xl font-semibold tracking-tight text-balance sm:text-3xl"
    >
      {album.title}
    </h1>
    <div class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
      <p class="flex flex-wrap gap-x-3 gap-y-1 text-sm tabular-nums opacity-70">
        {album.period && <span data-testid="album-period">{album.period}</span>}
        <span data-testid="result-count" aria-live="polite">
          {shown === total ? `${total} 枚` : `${total} 枚中 ${shown} 枚`}
        </span>
      </p>
      {shown > 0 && (
        <SlideshowButton onStart$={onSlideshow$} class="ml-auto sm:hidden" />
      )}
    </div>
    {album.description && (
      <p
        data-testid="album-description"
        class="mt-3 max-w-prose text-sm leading-relaxed whitespace-pre-line opacity-90 sm:text-base"
      >
        {album.description}
      </p>
    )}
  </div>
);
