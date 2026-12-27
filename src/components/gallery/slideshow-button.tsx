import type { QRL } from "@builder.io/qwik";
import { CHIP } from "./filter-chip";

/**
 * Plays the photos the page lists (slideshow-view.tsx). As big as the
 * filters' chips, with a border: a button, not one more filter. The icon is
 * not a bare ▶, which is a video's; on phones it stands alone.
 */
export const SlideshowButton = ({
  onStart$,
  class: extra,
}: {
  onStart$: QRL<() => void>;
  class?: string;
}) => (
  <button
    type="button"
    data-testid="slideshow-button"
    aria-label="スライドショー"
    title="スライドショー"
    class={[
      CHIP,
      "shrink-0 gap-1.5 border-white/30 bg-white/[0.09] px-3.5 whitespace-nowrap hover:border-white/70 hover:bg-white/15",
      extra,
    ]}
    onClick$={onStart$}
  >
    {/* A screen on its stand, playing */}
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 4h19M4 4v11h16V4M9 15l-2 6M15 15l2 6" />
      <path d="M10.5 7.2v4.6l3.8-2.3z" fill="currentColor" stroke-width="1" />
    </svg>
    <span class="max-sm:hidden">スライドショー</span>
  </button>
);
