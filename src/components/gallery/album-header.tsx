import { component$ } from "@builder.io/qwik";

import { SiteNav } from "../layout/site-nav";
import { ALBUM_LIST_HREF, type AlbumSummary } from "./albums";

/** Above the gallery when it shows one album (/album/<id>/). */
export const AlbumHeader = component$<{ album: AlbumSummary }>(({ album }) => (
  <div class="mb-5 px-1">
    <div class="flex flex-wrap items-center gap-x-3">
      {/* Plain <a>s: see the note in components/layout/header.tsx. */}
      <nav aria-label="戻る" class="flex gap-4 text-sm">
        <a
          href={ALBUM_LIST_HREF}
          class="inline-flex min-h-11 items-center opacity-80 hover:opacity-100 sm:min-h-8"
        >
          ← アルバム
        </a>
        <a
          href="/"
          class="inline-flex min-h-11 items-center opacity-80 hover:opacity-100 sm:min-h-8"
        >
          すべての写真
        </a>
      </nav>
      <SiteNav section={ALBUM_LIST_HREF} compact />
    </div>
    <h1
      data-testid="album-title"
      class="mt-2 text-2xl font-semibold tracking-tight text-balance sm:text-3xl"
    >
      {album.title}
    </h1>
    {album.period && (
      <p data-testid="album-period" class="mt-1 text-sm opacity-70">
        {album.period}
      </p>
    )}
    {album.description && (
      <p
        data-testid="album-description"
        class="mt-3 max-w-prose text-sm leading-relaxed whitespace-pre-line opacity-90 sm:text-base"
      >
        {album.description}
      </p>
    )}
  </div>
));
