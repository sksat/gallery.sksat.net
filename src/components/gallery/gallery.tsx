import {
  component$,
  $,
  useComputed$,
  useContextProvider,
  useSignal,
  useStore,
  useVisibleTask$,
} from "@builder.io/qwik";
import { useLocation } from "@builder.io/qwik-city";

import { CAMERA_PREVIEWS } from "./camera-link";
import { useGalleryIndex } from "~/routes/layout";
import {
  transformMediaInfo,
  type CameraJSON,
  type MediaInfo,
  type MediaInfoJSON,
} from "./types";
import {
  galleryStateFromUrl,
  cameraCounts,
  galleryUrl,
  neighborIds,
  photoDetailUrl,
  photoUrl,
  visibleMedia,
  type GalleryUrlState,
} from "./logic";
import { AlbumHeader } from "./album-header";
import {
  albumIdFromPath,
  albumPhotoDetailUrl,
  albumPhotoUrl,
  albumUrl,
  type Album,
} from "./albums";
import { DateHeader } from "./date-header";
import { CameraFilter } from "./camera-filter";
import { SectionHeading } from "./digitized-list";
import { FilterChip } from "./filter-chip";
import {
  cameraHref,
  cameraLabel,
  cameraPreviews,
  cameraSlug,
  findCamera,
} from "./cameras";
import { GRID_CANDIDATES, imageUrl, photoSize, srcSet } from "./images";
import {
  aspectOf,
  FILLER_GROW,
  hasKnownSize,
  tileAspect,
  tileStyle,
} from "./tile";
import { PhotoOverlay } from "./photo-overlay";
import { OPEN_PREVIEW } from "./hover-card";
import { SlideshowButton } from "./slideshow-button";
import { Slideshow } from "./slideshow-view";
import {
  DEFAULT_SORT,
  SORT_LABELS,
  sortMedia,
  type SortKind,
  type SortOrder,
} from "./sort";
import {
  DEFAULT_TAG_MODE,
  mediaTags,
  tagCounts,
  toggleTag,
  type TagFilter,
  type TagMatchMode,
} from "./tags";

const S3_BASE = import.meta.env.VITE_S3_BASE_URL;
// Image Worker base (workers/image); unset in dev/tests to use the originals.
const IMAGE_BASE = import.meta.env.VITE_IMAGE_BASE_URL;

type GalleryState = GalleryUrlState;

type GalleryProps = {
  /**
   * The camera of a /camera/<slug>/ page, from its route: the gallery is
   * then that camera's photos alone, newest first, with no filters.
   */
  camera?: CameraJSON;
  /**
   * Show this many tiles first, and as many more each time the end of the
   * grid scrolls into view or 「さらに表示」 is pressed (the photos are all
   * loaded already; the overlay steps through all of them).
   */
  limit?: number;
  /** Where 「さらに表示」 leads without JavaScript. */
  moreHref?: string;
  /**
   * The photo of a /photo/<id>/ page, from its route: what the overlay
   * shows for it when it is in no list (unlisted).
   */
  photo?: MediaInfoJSON;
  /**
   * The album of an /album/<id>/ page, or the public one a photo is open
   * over (`?album=`): the gallery is then its photos alone, in its order,
   * with the tag and camera filters.
   */
  album?: Album;
};

const SORT_KINDS: SortKind[] = ["new", "old", "random"];

/** The filter a tag in the info panel sets: that tag alone. */
const tagOnly = (tag: string): TagFilter => ({
  tags: [tag],
  mode: DEFAULT_TAG_MODE,
});

// A fresh seed for "random"; kept out of the pure sort code.
const newSeed = () => Math.floor(Math.random() * 2 ** 31);

const MODE_LABELS: Record<TagMatchMode, string> = {
  and: "すべて含む",
  or: "どれかを含む",
};

/**
 * Marks the history entries the overlay pushed (`history.state`), so
 * closing it goes back to the list entry under it.
 */
const OVERLAY_ENTRY = "galleryOverlay";

/**
 * The list's URL (`/` with its query). `camera` is the list's known
 * camera: an unknown `?camera=` is dropped rather than turned into a 404
 * page.
 */
const listUrl = (s: GalleryState, camera: string | null, album?: Album) =>
  album
    ? albumUrl(album.id, s.filter, camera)
    : galleryUrl(s.filter, s.sort, camera, s.date);

/**
 * The URL of a photo open over the list: the photo's URL with the list in
 * its query, so a reload or a shared link opens the same, and Cloudflare
 * Web Analytics (which records the path, not the query) counts the view.
 * (Over an unlisted album, the photo's URL alone: albums.ts.)
 */
const overlayUrl = (
  s: GalleryState,
  camera: string | null,
  imageId: string,
  album?: Album,
) =>
  album
    ? albumPhotoUrl(imageId, album, s.filter, camera)
    : photoUrl(imageId, s.filter, s.sort, camera, s.date);

/** The open photo's detail page, in the same list. */
const detailUrl = (
  s: GalleryState,
  camera: string | null,
  imageId: string,
  album?: Album,
) =>
  album
    ? albumPhotoDetailUrl(imageId, album, s.filter, camera)
    : photoDetailUrl(imageId, s.filter, s.sort, camera, s.date);

/** What a URL says to show; an album has its own order and no date. */
const stateFromUrl = (url: URL, album?: Album): GalleryState => {
  const state = galleryStateFromUrl(url);
  return album ? { ...state, sort: DEFAULT_SORT, date: null } : state;
};

const isOverlayEntry = () =>
  (window.history.state as Record<string, unknown> | null)?.[OVERLAY_ENTRY] ===
  true;

/** Keys that act on the focused control rather than on the photo. */
const isControl = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  t.closest("a, button, input, select, textarea, [contenteditable]") !== null;

export default component$<GalleryProps>((props) => {
  const location = useLocation();
  // Loaded by the layout for every page (public photos and cameras only).
  const index = useGalleryIndex();
  // The overlay's camera links preview their camera (camera-link.tsx).
  const cameraCards = useComputed$(() =>
    cameraPreviews(
      index.value.media.map(transformMediaInfo),
      index.value.cameras,
    ),
  );
  useContextProvider(CAMERA_PREVIEWS, cameraCards);
  const state = useStore<GalleryState>(stateFromUrl(location.url, props.album));
  // Aspect ratios of loaded photos whose size the API did not give.
  const natural = useStore<Record<string, number>>({});
  const grid = useSignal<HTMLElement>();
  const chips = useSignal<HTMLElement>();
  // How many tiles are shown, when not all (`limit`).
  const shown = useSignal<number | undefined>(props.limit);
  const sentinel = useSignal<HTMLElement>();
  /** The photos the slideshow plays, while it does. */
  const playing = useSignal<MediaInfo[] | null>(null);
  const showMore = $(() => {
    if (shown.value !== undefined && props.limit !== undefined)
      shown.value += props.limit;
  });
  // More as the end of the grid comes near (it is re-rendered, and so
  // observed again, after each step).
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    track(() => shown.value);
    const el = track(() => sentinel.value);
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) showMore();
      },
      { rootMargin: "400px" },
    );
    observer.observe(el);
    cleanup(() => observer.disconnect());
  });
  // On phones the filters are one line that scrolls: a tag chosen by the
  // URL may be out of view.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    const row = chips.value;
    const chip = row?.querySelector("[aria-pressed=true]");
    if (!row || !chip) return;
    const r = row.getBoundingClientRect();
    const c = chip.getBoundingClientRect();
    if (c.right > r.right || c.left < r.left)
      row.scrollLeft += c.left - r.left - (r.width - c.width) / 2;
  });
  // Photos of unknown size that loaded before the page resumed (cached
  // ones) fired their load event before anything could hear it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    for (const img of grid.value?.querySelectorAll<HTMLImageElement>(
      "img[data-unsized]",
    ) ?? []) {
      const a = img.complete
        ? aspectOf(img.naturalWidth, img.naturalHeight)
        : null;
      const id = img.dataset.unsized;
      if (a !== null && id) natural[id] = a;
    }
  });

  // What to show for the current URL state.
  const view = useComputed$(() => {
    const { album } = props;
    // Every photo there is here: the album's, or the public ones.
    const media = (album?.photos ?? index.value.media).map(transformMediaInfo);
    // An album is in its own order already.
    const inOrder = (entries: { index: number; value: MediaInfo }[]) =>
      album ? entries : sortMedia(entries, state.sort);
    // The open photo: from the list, or the photo of this /photo/<id>/ page
    // when it is in none (unlisted: open over the list it is not in, with
    // no previous / next). Any other photo not in the list is not opened.
    const selected =
      state.selectedImageId === null
        ? undefined
        : (media.find((m) => m.id === state.selectedImageId) ??
          (props.photo?.id === state.selectedImageId
            ? transformMediaInfo(props.photo)
            : undefined));
    // An unknown /camera/<slug>/ is already a 404 from its route loader;
    // an unknown `?camera=` is no filter.
    const cameraInfo =
      state.camera === null
        ? null
        : props.camera?.slug === state.camera
          ? props.camera
          : findCamera(index.value.cameras, media, state.camera);
    const camera = cameraInfo === null ? null : state.camera;
    // With a camera or a calendar date, "every photo" means every photo
    // taken with that camera, then: the tag counts and the arrow-key
    // fallback use it.
    const scope = visibleMedia(
      media,
      { tags: [], mode: state.filter.mode },
      camera,
      state.date,
    );
    const filteredMedia = inOrder(
      visibleMedia(media, state.filter, camera, state.date),
    );
    // Every listed photo's id in display order (the arrows' fallback): the
    // date's when the photo is on it, else the whole camera or gallery.
    const allIds = inOrder(
      selected && scope.some((m) => m.value.id === selected.id)
        ? scope
        : visibleMedia(media, { tags: [], mode: state.filter.mode }, camera),
    ).map((m) => m.value.id);
    const filteredIds = filteredMedia.map((m) => m.value.id);
    const around =
      state.selectedImageId === null
        ? { prev: null, next: null }
        : neighborIds(state.selectedImageId, filteredIds, allIds);
    // What the other filters leave, of every camera.
    const anyCamera = visibleMedia(media, state.filter, null, state.date).map(
      (m) => m.value,
    );
    return {
      selected,
      cameraInfo,
      camera,
      scope,
      filteredMedia,
      /** The camera filter's choices: counted with the other filters. */
      cameraChoices: cameraCounts(
        anyCamera,
        cameraInfo && camera !== null
          ? { slug: camera, name: cameraInfo.name }
          : null,
      ),
      /** The camera filter's 「すべてのカメラ」 count. */
      cameraTotal: anyCamera.length,
      /** Every listed photo's id in display order (arrow-key fallback). */
      allIds,
      /** The filtered photos' ids in display order. */
      filteredIds,
      /** Whether the open photo has one before / after it (swipes). */
      neighbors: {
        prev: around.prev !== null,
        next: around.next !== null,
      },
    };
  });

  // An unknown `?camera=` filters nothing: take it out of the address too,
  // so the URL says what the page shows. Only a loaded URL can have one
  // (the select and the entries this page writes never do).
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    const loaded = galleryStateFromUrl(location.url).camera;
    if (
      props.camera ||
      loaded === null ||
      // Changed since (the select): known.
      state.camera !== loaded ||
      findCamera(
        index.value.cameras,
        (props.album?.photos ?? index.value.media).map(transformMediaInfo),
        loaded,
      ) !== null
    )
      return;
    state.camera = null;
    const id = state.selectedImageId;
    window.history.replaceState(
      window.history.state,
      "",
      id === null
        ? listUrl(state, null, props.album)
        : overlayUrl(state, null, id, props.album),
    );
  });

  // Filter and sort changes replace the history entry instead of pushing
  // one, so Back leaves the gallery rather than undoing each click. They
  // are behind the overlay, so the list is what is shown.
  const setFilter = $((filter: TagFilter) => {
    state.filter = filter;
    window.history.replaceState(
      null,
      "",
      listUrl(state, view.value.camera, props.album),
    );
  });

  const setSort = $((sort: SortOrder) => {
    state.sort = sort;
    window.history.replaceState(
      null,
      "",
      listUrl(state, view.value.camera, props.album),
    );
  });

  const setCamera = $((camera: string | null) => {
    state.camera = camera;
    window.history.replaceState(null, "", listUrl(state, camera, props.album));
  });

  // Opening a photo pushes its URL over the list's.
  const openImage = $((imageId: string) => {
    if (state.selectedImageId === null) {
      // Clicking an <img> does not move focus, so a chip or AND/OR radio
      // would keep it and react to Space/arrow keys behind the overlay.
      (document.activeElement as HTMLElement | null)?.blur();
    }
    state.selectedImageId = imageId;
    window.history.pushState(
      { [OVERLAY_ENTRY]: true },
      "",
      overlayUrl(state, view.value.camera, imageId, props.album),
    );
  });

  // The photos listed now, in the same order, over the whole screen.
  const startSlideshow = $(() => {
    playing.value = view.value.filteredMedia.map((m) => m.value);
    // Not on an iPhone, or refused: it covers the page all the same.
    document.documentElement.requestFullscreen?.().catch(() => undefined);
  });

  // Closing the slideshow by a press on its photo opens that photo.
  const endSlideshow = $((photoId?: string) => {
    playing.value = null;
    if (photoId !== undefined) openImage(photoId);
  });

  // Closing returns to the list entry the overlay was pushed over, so
  // Forward reopens the photo and Back leaves the list. A photo URL that
  // was loaded as it is (a shared link, a reload) has no list entry under
  // it: it is replaced by the list instead.
  const closeImage = $(() => {
    // Already closed (a second click before the overlay went away).
    if (state.selectedImageId === null) return;
    state.selectedImageId = null;
    if (isOverlayEntry()) window.history.back();
    else
      window.history.replaceState(
        null,
        "",
        listUrl(state, view.value.camera, props.album),
      );
  });

  // A tag in the info panel: close the photo and show the photos with
  // that tag (of the camera, when there is one), as a new history entry
  // (Back returns to the photo). A camera page and an album leave for the
  // gallery.
  const filterByTag = $((tag: string) => {
    const filter = tagOnly(tag);
    if (props.album) {
      // Of every photo: the album's own filters are over its grid.
      window.location.assign(galleryUrl(filter));
      return;
    }
    // An unknown `?camera=` is dropped.
    const camera = view.value.camera;
    const url = galleryUrl(filter, state.sort, camera);
    if (props.camera) {
      window.location.assign(url);
      return;
    }
    state.filter = filter;
    state.selectedImageId = null;
    state.camera = camera;
    state.date = null;
    window.history.pushState(null, "", url);
  });

  // Arrow keys replace the entry, so one Back returns to the list. It
  // keeps its mark: a photo URL loaded as it is has no list entry under
  // it to go back to.
  const stepImage = $((imageId: string) => {
    state.selectedImageId = imageId;
    window.history.replaceState(
      window.history.state,
      "",
      overlayUrl(state, view.value.camera, imageId, props.album),
    );
  });

  // Back/Forward: restore the photo and filter from the URL we pushed.
  const onPopState = $(() => {
    const url = new URL(window.location.href);
    const { album } = props;
    const albumId = albumIdFromPath(url.pathname);
    if (albumId !== null && albumId !== album?.id) {
      // Back to an album from its photo's URL after that was reloaded: an
      // unlisted album is not in the URL, so this page does not have it.
      window.location.reload();
      return;
    }
    const next = stateFromUrl(url, album);
    // Nor are its filters in the URL of an open photo: they stay.
    if (album?.unlisted && next.selectedImageId !== null) {
      state.selectedImageId = next.selectedImageId;
      return;
    }
    Object.assign(state, next);
  });

  // ←/→ and swipes. A photo opened from a URL may not match the filter;
  // browse everything then instead of leaving them dead. An unlisted photo
  // is in neither list, so they do nothing on it.
  const step = $((direction: "prev" | "next") => {
    const current = state.selectedImageId;
    if (current === null) return;
    const { allIds, filteredIds } = view.value;
    const nextId = neighborIds(current, filteredIds, allIds)[direction];
    if (nextId !== null) stepImage(nextId);
  });

  const onKeyDown = $((event: KeyboardEvent) => {
    const current = state.selectedImageId;
    // Alt/Cmd+Arrow is the browser's Back/Forward; leave it alone.
    if (current === null || event.altKey || event.metaKey || event.ctrlKey)
      return;
    // Arrows in a text field (the share URL) move the caret. Checked here
    // because qwikloader runs document listeners before stoppropagation.
    if (
      event.target instanceof HTMLInputElement &&
      event.target.type === "text"
    )
      return;

    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      step(event.key === "ArrowRight" ? "next" : "prev");
    } else if (event.key === "Escape" && !event.isComposing) {
      // An open preview card takes this Esc (hover-card.tsx).
      if (!document.querySelector(`[${OPEN_PREVIEW}]`)) closeImage();
    } else if (
      event.key === "Enter" &&
      !event.shiftKey &&
      // Not a held Enter that just opened the photo from a control.
      !event.repeat &&
      !event.isComposing &&
      !isControl(event.target) &&
      view.value.selected
    ) {
      // Enter opens the photo's detail page, like its button, as a new
      // entry over the overlay's: Back from it returns to the photo open
      // over its list. A focused link or button keeps its own Enter.
      window.location.assign(
        detailUrl(state, view.value.camera, current, props.album),
      );
    }
  });

  // Window/document listeners are bound to this root element rather than via
  // useOnWindow/useOnDocument: with those, Qwik 1.19 also copies the listeners
  // onto the first element created in a client re-render (the overlay), so
  // every keydown ran twice and ArrowRight skipped a photo.
  return (
    <>
      <div
        class="px-1 py-2 sm:px-2"
        window:onPopState$={onPopState}
        document:onKeyDown$={onKeyDown}
      >
        {(() => {
          const { selected, camera, scope, filteredMedia } = view.value;
          const selectedTags = state.filter.tags;
          const cameraPage = props.camera !== undefined;
          const { album } = props;

          return (
            <>
              {state.date !== null && <DateHeader date={state.date} />}
              {album && (
                <AlbumHeader
                  album={album}
                  shown={filteredMedia.length}
                  total={album.photos.length}
                  onSlideshow$={startSlideshow}
                />
              )}
              {cameraPage && (
                <div class="-mt-2 px-1 pb-2">
                  <SectionHeading
                    id="camera-photos"
                    // With the gallery's tag filter and sort order.
                    href={props.moreHref}
                    linkText="ギャラリーで見る"
                    onSlideshow$={startSlideshow}
                  >
                    このカメラで撮影した写真
                  </SectionHeading>
                </div>
              )}
              {!cameraPage && (
                // The count, the filters, and at the right end the slideshow and
                // the sort. On phones: all but the filters in the first line (with
                // 「クリア」), then the filters in one that scrolls sideways.
                <div
                  class={[
                    "mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-sm sm:flex-nowrap sm:items-start",
                    // The page's first line: beside the site's menu button.
                    !album && state.date === null && "menu:pl-13",
                  ]}
                >
                  {!album && (
                    <span
                      data-testid="result-count"
                      aria-live="polite"
                      // Room for 3 digits, so the filters after it stay put.
                      class="shrink-0 text-lg font-semibold tabular-nums max-sm:order-1 sm:flex sm:min-h-9 sm:min-w-[3.6em] sm:items-center"
                    >
                      {filteredMedia.length} 枚
                    </span>
                  )}
                  <div class="contents sm:flex sm:min-w-0 sm:flex-1 sm:flex-wrap sm:items-center sm:gap-2">
                    <div class="relative w-full max-sm:order-4 sm:contents">
                      <div
                        ref={chips}
                        data-testid="filter-row"
                        // Not positioned (the box around it is): it would
                        // clip the camera's list, which opens out of it.
                        class="-mx-2 flex [scrollbar-width:none] gap-2 overflow-x-auto px-2 py-1 sm:contents [&>*]:shrink-0"
                      >
                        {view.value.cameraChoices.length > 0 && (
                          <CameraFilter
                            choices={view.value.cameraChoices}
                            selected={camera}
                            total={view.value.cameraTotal}
                            onChange$={setCamera}
                          />
                        )}
                        <div
                          role="group"
                          aria-label="タグで絞り込む"
                          class="contents [&>*]:shrink-0"
                        >
                          {tagCounts(scope.map((m) => m.value)).map(
                            ({ tag, count }) => (
                              <FilterChip
                                key={tag}
                                testId="tag-chip"
                                label={tag}
                                count={count}
                                pressed={selectedTags.includes(tag)}
                                onToggle$={() =>
                                  setFilter({
                                    tags: toggleTag(state.filter.tags, tag),
                                    mode: state.filter.mode,
                                  })
                                }
                              />
                            ),
                          )}
                        </div>
                      </div>
                    </div>
                    {selectedTags.length >= 2 && (
                      <fieldset class="flex gap-3 max-sm:order-5 max-sm:w-full sm:ml-2">
                        <legend class="sr-only">複数タグの条件</legend>
                        {(["and", "or"] as const).map((mode) => (
                          <label
                            key={mode}
                            class="flex min-h-10 items-center gap-1.5 sm:min-h-9"
                          >
                            <input
                              type="radio"
                              name="tag-mode"
                              value={mode}
                              checked={state.filter.mode === mode}
                              onChange$={() =>
                                setFilter({ tags: state.filter.tags, mode })
                              }
                            />
                            {MODE_LABELS[mode]}
                          </label>
                        ))}
                      </fieldset>
                    )}
                    {selectedTags.length > 0 && (
                      <button
                        type="button"
                        class="min-h-10 opacity-70 hover:opacity-100 max-sm:order-2 sm:ml-2 sm:min-h-9"
                        onClick$={() =>
                          setFilter({ tags: [], mode: state.filter.mode })
                        }
                      >
                        クリア
                      </button>
                    )}
                  </div>
                  {/* (An album's count is in its header, and it has its own
                      order.) */}
                  {album && filteredMedia.length > 0 && (
                    // On phones it is in the header: the filters scroll there.
                    <SlideshowButton
                      onStart$={startSlideshow}
                      class="max-sm:hidden"
                    />
                  )}
                  {!album && (
                    <span class="flex shrink-0 items-center gap-1 max-sm:order-3 max-sm:ml-auto">
                      {filteredMedia.length > 0 && (
                        <SlideshowButton
                          onStart$={startSlideshow}
                          class="mr-2"
                        />
                      )}
                      {state.sort.kind === "random" && (
                        <button
                          type="button"
                          data-testid="reshuffle"
                          aria-label="シャッフル"
                          title="シャッフル"
                          class="inline-flex size-10 items-center justify-center rounded opacity-80 hover:opacity-100 sm:size-9"
                          onClick$={() =>
                            setSort({ kind: "random", seed: newSeed() })
                          }
                        >
                          {/* Shuffle arrows */}
                          <svg
                            viewBox="0 0 24 24"
                            width="18"
                            height="18"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M16 3h5v5" />
                            <path d="M4 20 21 3" />
                            <path d="M21 16v5h-5" />
                            <path d="m15 15 6 6" />
                            <path d="M4 4l5 5" />
                          </svg>
                        </button>
                      )}
                      {/* As wide as the chosen label, where browsers can
                            (else as the longest), with its own chevron. */}
                      <span class="relative inline-flex">
                        <select
                          data-testid="sort-select"
                          aria-label="並び順"
                          class="field-sizing-content min-h-10 cursor-pointer appearance-none rounded bg-transparent pr-5 pl-6 focus-visible:outline-2 focus-visible:outline-white sm:min-h-9 [&>option]:bg-[var(--color-bg)]"
                          onChange$={(_, el) => {
                            const kind = el.value as SortKind;
                            setSort({
                              kind,
                              seed: kind === "random" ? newSeed() : 0,
                            });
                          }}
                        >
                          {SORT_KINDS.map((kind) => (
                            <option
                              key={kind}
                              value={kind}
                              selected={state.sort.kind === kind}
                            >
                              {SORT_LABELS[kind]}
                            </option>
                          ))}
                        </select>
                        {/* Two arrows, up and down: an order. */}
                        <svg
                          viewBox="0 0 24 24"
                          width="16"
                          height="16"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"
                          class="pointer-events-none absolute top-1/2 left-0 -translate-y-1/2"
                        >
                          <path d="M7 5v14M4 8l3-3 3 3M17 19V5M14 16l3 3 3-3" />
                        </svg>
                        <svg
                          viewBox="0 0 24 24"
                          width="14"
                          height="14"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"
                          class="pointer-events-none absolute top-1/2 right-0 -translate-y-1/2 opacity-70"
                        >
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </span>
                    </span>
                  )}
                </div>
              )}
              {/*
                Justified rows (tile.ts): each tile keeps its photo's
                aspect ratio and a row's tiles widen by the same factor, so
                a row stays straight and no photo is cropped. The row
                height steps with the width, so a 16:9 photo sits about
                2-3 per row. The trailing filler takes the last row's
                space so it is not stretched.
              */}
              <div
                ref={grid}
                data-testid="gallery-grid"
                class="flex flex-wrap items-start gap-1 [--row-h:6rem] sm:[--row-h:8rem] md:[--row-h:10rem] lg:[--row-h:12rem] xl:[--row-h:15rem]"
              >
                {
                  // 選択した画像をオーバーレイ表示
                  selected && (
                    <PhotoOverlay
                      key="overlay"
                      src={{ id: selected.id, file: selected.file }}
                      onClose$={closeImage}
                      info={selected}
                      detailHref={detailUrl(state, camera, selected.id, album)}
                      tagLinks={mediaTags(selected).map((tag) => ({
                        tag,
                        href: album
                          ? galleryUrl(tagOnly(tag))
                          : galleryUrl(tagOnly(tag), state.sort, camera),
                      }))}
                      onTag$={filterByTag}
                      neighbors={view.value.neighbors}
                      onStep$={step}
                    />
                  )
                }
                {
                  // 画像の一覧表示
                  filteredMedia.slice(0, shown.value).map((m) => {
                    const id = m.value.id;
                    const known = hasKnownSize(m.value);
                    return (
                      <div
                        key={id}
                        data-testid="gallery-tile"
                        data-photo-id={id}
                        class="group relative aspect-(--ar) min-w-0 basis-[calc(var(--row-h)*var(--ar))] overflow-hidden"
                        style={tileStyle(tileAspect(m.value, natural[id]))}
                      >
                        <img
                          data-testid="gallery-image"
                          // Its size is not known: the tile is 3:2 until the
                          // image loads, then takes the image's own shape.
                          data-unsized={known ? undefined : id}
                          class="block h-full w-full cursor-pointer object-cover"
                          {...photoSize(m.value)}
                          onLoad$={
                            known
                              ? undefined
                              : $((_: Event, img: HTMLImageElement) => {
                                  const a = aspectOf(
                                    img.naturalWidth,
                                    img.naturalHeight,
                                  );
                                  if (a !== null) natural[id] = a;
                                })
                          }
                          onClick$={() => openImage(id)}
                          src={imageUrl(S3_BASE, m.value, IMAGE_BASE, "h240")}
                          srcset={srcSet(
                            S3_BASE,
                            m.value,
                            IMAGE_BASE,
                            GRID_CANDIDATES,
                          )}
                          loading="lazy"
                          decoding="async"
                        />
                        <div class="pointer-events-none absolute bottom-0 left-0 w-full bg-black/50 p-2.5 text-left text-white opacity-0 transition-opacity duration-500 group-focus-within:opacity-100 group-hover:opacity-100">
                          <div>{m.value.takenText}</div>
                          {!m.value.camera && m.value.maker && (
                            <div>{m.value.maker}</div>
                          )}
                          {m.value.camera && (
                            <div>
                              {/*
                              Clickable only while the caption shows, so a
                              click on an unhovered tile still opens the
                              photo. Plain <a>: see layout/header.tsx.
                            */}
                              <a
                                data-testid="camera-link"
                                href={cameraHref(cameraSlug(m.value.camera))}
                                class="pointer-events-none text-white underline decoration-white/50 underline-offset-2 group-focus-within:pointer-events-auto group-hover:pointer-events-auto hover:decoration-white"
                              >
                                {cameraLabel(m.value.camera)}
                              </a>
                            </div>
                          )}
                          <div class="flex gap-2">
                            {m.value.tags.map((tag) => (
                              <div key={tag}>{tag}</div>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })
                }
                {/*
                  A string: Qwik adds "px" to a number under a kebab-case
                  key. -ml-1 takes back the gap, so the filler fits even
                  after a full last row (never a line of its own).
                */}
                <div
                  aria-hidden="true"
                  class="-ml-1"
                  style={{ "flex-grow": String(FILLER_GROW) }}
                />
              </div>
              {shown.value !== undefined &&
                filteredMedia.length > shown.value && (
                  <div ref={sentinel} class="mt-4 flex justify-center">
                    {/* Without JS, the gallery with all of them. */}
                    <a
                      href={props.moreHref}
                      data-testid="show-more"
                      preventdefault:click
                      onClick$={showMore}
                      class="inline-flex min-h-11 items-center rounded-full border border-white/30 px-4 text-sm text-[var(--color-text)] hover:border-white/70"
                    >
                      さらに表示
                    </a>
                  </div>
                )}
            </>
          );
        })()}
      </div>
      {playing.value && (
        <Slideshow photos={playing.value} onClose$={endSlideshow} />
      )}
    </>
  );
});
