import {
  $,
  component$,
  useSignal,
  useTask$,
  useVisibleTask$,
  type QRL,
} from "@builder.io/qwik";
import { Link } from "@builder.io/qwik-city";
import { notShownInAlbum, type AlbumVisibility } from "@shared/album/album";
import { dropIndex, moveBefore, NOT_SHOWN_LABELS } from "~/lib/album";
import type { AlbumPhoto } from "~/lib/db-album";
import { thumbVideo } from "~/lib/types";
import { Thumb } from "./thumb";
import { muted } from "./ui";

// An album's photos in its order, on its page: tiles with a tick box,
// moved by dragging. With a mouse a tile can be dragged anywhere on it; a
// finger drags its handle (the rest of the tile scrolls the page); and the
// focused handle moves it with the arrow keys. Ticked photos move
// together. The move is shown at once and saved when it is done.

type Props = {
  photos: AlbumPhoto[];
  visibility: AlbumVisibility;
  /** The photo the cover is now. */
  coverId: number | null;
  picked: number[];
  imageBase: string | null;
  onPick$: QRL<(ids: number[]) => void>;
  /** Saves a move; false when it failed (the order goes back). */
  onMove$: QRL<(ids: number[], before: number | null) => Promise<boolean>>;
};

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** A mouse press becomes a drag after this many pixels. */
const DRAG_PX = 6;
/** Keys within this time are one move. */
const KEY_SAVE_MS = 700;
/** Near the screen's edge (px) a drag scrolls the page. */
const EDGE = 72;

export const AlbumGrid = component$<Props>(
  ({ photos, visibility, coverId, picked, imageBase, onPick$, onMove$ }) => {
    const grid = useSignal<HTMLUListElement>();
    /** The order shown: the saved one, or a move being saved. */
    const order = useSignal<number[]>(photos.map((p) => p.id));
    useTask$(({ track }) => {
      order.value = track(() => photos).map((p) => p.id);
    });
    /** Photos being dragged, and the place they would drop at. */
    const dragged = useSignal<number[]>([]);
    const dropAt = useSignal<number | null>(null);
    /** Read out after a move with the keys. */
    const announced = useSignal("");
    /** The photos the keys are moving, until they are saved. */
    const keyed = useSignal<number[]>([]);

    const save = $(async (ids: number[], before: number | null) => {
      const was = photos.map((p) => p.id);
      order.value = moveBefore(order.value, ids, before);
      if (order.value.every((id, i) => id === was[i])) return;
      if (!(await onMove$(ids, before))) order.value = was;
    });

    const moveByKey = $((id: number, key: string) => {
      const el = grid.value;
      const at = order.value.indexOf(id);
      if (!el || at === -1) return;
      const columns =
        getComputedStyle(el).gridTemplateColumns.split(" ").length;
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns }[key];
      const to = Math.min(
        Math.max(at + (step ?? columns), 0),
        order.value.length - 1,
      );
      if (to === at) return;
      const rest = order.value.filter((x) => x !== id);
      order.value = moveBefore(order.value, [id], rest[to] ?? null);
      keyed.value = [id];
      announced.value = `${order.value.length} 枚中 ${to + 1} 番目`;
      // Its tile moved in the page: keep the focus on its handle.
      requestAnimationFrame(() =>
        el
          .querySelector<HTMLElement>(
            `[data-album-photo="${id}"] [data-drag-handle]`,
          )
          ?.focus(),
      );
    });

    // Pointer events on the grid: the listeners must be able to cancel the
    // browser's own drag and scroll, so they are not Qwik's (async) ones.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      const el = track(() => grid.value);
      if (!el) return;
      const ac = new AbortController();
      cleanup(() => ac.abort());
      const { signal } = ac;
      let press: { id: number; x: number; y: number; pointer: number } | null =
        null;
      let last = { x: 0, y: 0 };
      let scroll = 0;
      let suppressClick = false;

      const tiles = () => [
        ...el.querySelectorAll<HTMLElement>("[data-album-photo]"),
      ];
      const place = () => {
        dropAt.value = dropIndex(
          tiles().map((t) => t.getBoundingClientRect()),
          last.x,
          last.y,
        );
      };
      const autoScroll = () => {
        if (dragged.value.length === 0) {
          scroll = 0;
          return;
        }
        const dy =
          last.y < EDGE
            ? last.y - EDGE
            : last.y > innerHeight - EDGE
              ? last.y - (innerHeight - EDGE)
              : 0;
        if (dy !== 0) {
          scrollBy(0, dy / 5);
          place();
        }
        scroll = requestAnimationFrame(autoScroll);
      };
      const stop = () => {
        press = null;
        dragged.value = [];
        dropAt.value = null;
        cancelAnimationFrame(scroll);
        scroll = 0;
      };

      el.addEventListener(
        "pointerdown",
        (e) => {
          suppressClick = false;
          const target = e.target as HTMLElement;
          const tile = target.closest<HTMLElement>("[data-album-photo]");
          if (!tile || e.button !== 0 || !e.isPrimary) return;
          const handle = target.closest("[data-drag-handle]") !== null;
          if (!handle && (e.pointerType !== "mouse" || target.closest("label")))
            return;
          press = {
            id: Number(tile.dataset.albumPhoto),
            x: e.clientX,
            y: e.clientY,
            pointer: e.pointerId,
          };
        },
        { signal },
      );
      // A link or an image would start the browser's own drag.
      el.addEventListener("dragstart", (e) => e.preventDefault(), { signal });
      window.addEventListener(
        "pointermove",
        (e) => {
          if (!press || e.pointerId !== press.pointer) return;
          last = { x: e.clientX, y: e.clientY };
          if (dragged.value.length === 0) {
            if (Math.hypot(last.x - press.x, last.y - press.y) < DRAG_PX)
              return;
            const chosen = JSON.parse(el.dataset.picked ?? "[]") as number[];
            dragged.value = chosen.includes(press.id) ? chosen : [press.id];
            suppressClick = true;
            scroll = requestAnimationFrame(autoScroll);
          }
          e.preventDefault();
          place();
        },
        { signal, passive: false },
      );
      window.addEventListener(
        "pointerup",
        (e) => {
          if (!press || e.pointerId !== press.pointer) return;
          const ids = dragged.value;
          const at = dropAt.value;
          stop();
          if (ids.length > 0 && at !== null) {
            save(ids, order.value[at] ?? null);
          }
        },
        { signal },
      );
      window.addEventListener("pointercancel", stop, { signal });
      window.addEventListener(
        "keydown",
        (e) => {
          if (e.key === "Escape" && dragged.value.length > 0) stop();
        },
        { signal },
      );
      // The click that ends a drag does not open the photo.
      el.addEventListener(
        "click",
        (e) => {
          if (!suppressClick) return;
          suppressClick = false;
          e.preventDefault();
          e.stopPropagation();
        },
        { signal, capture: true },
      );
      el.addEventListener(
        "keydown",
        (e) => {
          const handle = (e.target as HTMLElement).closest(
            "[data-drag-handle]",
          );
          const tile = handle?.closest<HTMLElement>("[data-album-photo]");
          if (!tile || !e.key.startsWith("Arrow")) return;
          e.preventDefault();
          moveByKey(Number(tile.dataset.albumPhoto), e.key);
        },
        { signal },
      );
    });

    // Saves the keys' move once they rest.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      const ids = track(() => keyed.value);
      if (ids.length === 0) return;
      const timer = setTimeout(async () => {
        keyed.value = [];
        const after = order.value.lastIndexOf(ids[ids.length - 1]);
        const before = order.value[after + 1] ?? null;
        const was = photos.map((p) => p.id);
        if (order.value.every((id, i) => id === was[i])) return;
        if (!(await onMove$(ids, before))) order.value = was;
      }, KEY_SAVE_MS);
      cleanup(() => clearTimeout(timer));
    });

    const byId = new Map(photos.map((p) => [p.id, p]));
    const pickedSet = new Set(picked);
    const draggedSet = new Set(dragged.value);

    return (
      <>
        <ul
          ref={grid}
          data-testid="album-photos"
          data-picked={JSON.stringify(
            order.value.filter((id) => pickedSet.has(id)),
          )}
          class={[
            "grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4",
            dragged.value.length > 0 && "cursor-grabbing select-none",
          ]}
        >
          {order.value.map((id, i) => {
            const p = byId.get(id);
            if (!p) return null;
            const name = nameOf(p.path);
            const on = pickedSet.has(id);
            const why = notShownInAlbum(visibility, p);
            return (
              <li
                key={id}
                data-album-photo={id}
                data-testid="album-photo"
                class={[
                  "group relative rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900",
                  on && "ring-2 ring-sky-500",
                  draggedSet.has(id) && "opacity-40",
                ]}
              >
                {/* Where the dragged photos would go: a line in the gap. */}
                {dropAt.value === i && (
                  <span
                    aria-hidden="true"
                    class="absolute inset-y-0 -left-[0.5rem] w-1 rounded-full bg-sky-500"
                  />
                )}
                {dropAt.value === order.value.length &&
                  i === order.value.length - 1 && (
                    <span
                      aria-hidden="true"
                      class="absolute inset-y-0 -right-[0.5rem] w-1 rounded-full bg-sky-500"
                    />
                  )}
                <label class="absolute top-0 right-0 z-10 flex size-11 cursor-pointer items-center justify-center sm:size-9">
                  <input
                    type="checkbox"
                    checked={on}
                    aria-label={`${name} を選ぶ`}
                    onChange$={(_, el) =>
                      onPick$(
                        el.checked
                          ? [...picked, id]
                          : picked.filter((x) => x !== id),
                      )
                    }
                    class="size-5 accent-sky-600"
                  />
                </label>
                <Link
                  href={`/media/${id}/`}
                  prefetch="js"
                  title={p.path}
                  class="block"
                >
                  <span class="relative block overflow-hidden rounded-t-xl">
                    <Thumb
                      file={p.file}
                      platform={p.platform}
                      rotation={p.rotation}
                      video={thumbVideo(p)}
                      imageBase={imageBase}
                      variant="list"
                      class={
                        why !== null && why !== "album"
                          ? "w-full opacity-40"
                          : "w-full"
                      }
                    />
                    <span class="absolute bottom-1.5 left-1.5 flex flex-wrap gap-1">
                      {id === coverId && (
                        <span class="rounded-full bg-zinc-900/85 px-2 py-0.5 text-xs font-medium text-white">
                          表紙
                        </span>
                      )}
                      {why !== null && why !== "album" && (
                        <span
                          data-testid="not-shown"
                          class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 ring-1 ring-amber-300 ring-inset"
                        >
                          {NOT_SHOWN_LABELS[why]}
                        </span>
                      )}
                    </span>
                  </span>
                </Link>
                <div class="flex items-center">
                  <span class={["min-w-0 flex-1 truncate px-2 text-xs", muted]}>
                    {name}
                  </span>
                  <button
                    type="button"
                    data-drag-handle
                    aria-label={`${name} を並べ替え`}
                    title="ドラッグか矢印キーで並べ替え"
                    class="grid size-11 shrink-0 cursor-grab touch-none place-items-center rounded-lg text-zinc-400 hover:text-zinc-700 sm:size-8 dark:hover:text-zinc-200"
                  >
                    <svg
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      aria-hidden="true"
                      class="size-5"
                    >
                      <path d="M7 4a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3ZM7 8.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3ZM7 13a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z" />
                    </svg>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <p role="status" class="sr-only">
          {announced.value}
        </p>
      </>
    );
  },
);
