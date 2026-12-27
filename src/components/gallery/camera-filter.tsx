import {
  $,
  component$,
  sync$,
  useContext,
  useId,
  useSignal,
  type QRL,
} from "@builder.io/qwik";

import { CAMERA_PREVIEWS } from "./camera-link";
import { CAMERA_KIND_LABELS } from "./cameras";
import { CHIP, CHIP_OFF, CHIP_ON, ChipCount } from "./filter-chip";
import { imageUrl } from "./images";
import { listboxStep } from "./listbox";

const S3_BASE = import.meta.env.VITE_S3_BASE_URL;
const IMAGE_BASE = import.meta.env.VITE_IMAGE_BASE_URL;

/** The chip's icon, and every camera's in the list. */
const CAMERA_ICON =
  "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z";

/** The id of the list's option `i`. */
const optionId = (list: string, i: number) => `${list}-${i}`;

/** A 24×24 stroke icon (an inline component). */
const Icon = ({ d, size = 16 }: { d: string; size?: number }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    class="shrink-0"
  >
    <path d={d} />
  </svg>
);

export interface CameraChoice {
  slug: string;
  name: string;
  /** Photos it took that the other filters leave. */
  count: number;
}

interface CameraFilterProps {
  choices: CameraChoice[];
  /** The chosen camera's slug; null: every camera. */
  selected: string | null;
  /** Photos the other filters leave, of every camera. */
  total: number;
  onChange$: QRL<(slug: string | null) => void>;
}

/**
 * The camera of the gallery's filters: a chip that opens a list of the
 * cameras (with their picture and how many photos each has), like a
 * select. The chosen camera fills the chip, with a × that takes it off.
 * The list is a listbox: arrows, Home/End, Enter/Space, Esc, and a click
 * or tap. Its pictures come from the lists the page has (cameraPreviews),
 * at the grid's preset, once the list is first opened.
 */
export const CameraFilter = component$<CameraFilterProps>((props) => {
  const previews = useContext(CAMERA_PREVIEWS, null);
  const uid = useId();
  const listId = `camera-filter-${uid}`;
  const root = useSignal<HTMLElement>();
  const trigger = useSignal<HTMLButtonElement>();
  const list = useSignal<HTMLElement>();
  const open = useSignal(false);
  // The pictures load once the list is wanted.
  const wanted = useSignal(false);
  const active = useSignal(-1);

  // Option 0 is every camera, then the cameras.
  const slugs = [null, ...props.choices.map((c) => c.slug)];
  const chosen = props.choices.find((c) => c.slug === props.selected);
  const selectedIndex = Math.max(0, slugs.indexOf(props.selected));

  const show = $((at?: number) => {
    active.value = at ?? selectedIndex;
    open.value = true;
    wanted.value = true;
    // Shown now (not after the render) so that it can take the focus.
    const el = list.value;
    if (el) {
      el.hidden = false;
      el.focus();
      document
        .getElementById(optionId(listId, active.value))
        ?.scrollIntoView({ block: "nearest" });
    }
  });
  const hide = $((refocus: boolean) => {
    open.value = false;
    if (refocus) trigger.value?.focus();
  });
  const choose = $(async (i: number) => {
    await hide(true);
    const slug = slugs[i] ?? null;
    if (slug !== props.selected) await props.onChange$(slug);
  });

  return (
    <div
      ref={root}
      // On phones the chip is in a row that scrolls sideways (gallery.tsx):
      // the list opens from the filters' box around it, or the row would
      // clip it.
      class="sm:relative"
      data-testid="camera-filter"
      onFocusOut$={(e: FocusEvent) => {
        const to = e.relatedTarget as Node | null;
        if (open.value && to && !root.value?.contains(to)) void hide(false);
      }}
      // A click or tap anywhere else closes the list. On an element: see
      // gallery.tsx on why not useOnDocument.
      document:onPointerDown$={(e: PointerEvent) => {
        const t = e.target as Node | null;
        if (open.value && t && !root.value?.contains(t)) void hide(false);
      }}
    >
      <div
        class={[
          CHIP,
          "max-w-full",
          chosen ? CHIP_ON : CHIP_OFF,
          // Room for the ×, whose own padding ends the chip.
          chosen ? "pr-0" : "",
        ]}
      >
        <button
          ref={trigger}
          type="button"
          data-testid="camera-filter-button"
          aria-haspopup="listbox"
          aria-expanded={open.value}
          aria-controls={listId}
          class="flex min-h-10 min-w-0 items-center gap-1.5 rounded-full pr-2 pl-3 sm:min-h-9"
          onClick$={() => (open.value ? hide(true) : show())}
          // The arrows open the list, as on a select (and do not scroll).
          onKeyDown$={[
            sync$((e: KeyboardEvent) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
              }
            }),
            $((e: KeyboardEvent) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") void show();
            }),
          ]}
        >
          <Icon d={CAMERA_ICON} />
          {chosen ? (
            <>
              <span class="sr-only">カメラ: </span>
              <span
                data-testid="camera-filter-name"
                class="max-w-[12rem] truncate"
              >
                {chosen.name}
              </span>
              <ChipCount count={chosen.count} />
            </>
          ) : (
            "カメラ"
          )}
          {/* A chevron: it opens a list. */}
          <Icon d="m6 9 6 6 6-6" size={14} />
        </button>
        {chosen && (
          <button
            type="button"
            data-testid="camera-filter-clear"
            aria-label="カメラの絞り込みを解除"
            title="カメラの絞り込みを解除"
            class="flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-black/15 sm:size-9"
            // It goes away: the focus moves to the chip, not to the page.
            onClick$={async () => {
              trigger.value?.focus();
              await props.onChange$(null);
            }}
          >
            <Icon d="M18 6 6 18M6 6l12 12" />
          </button>
        )}
      </div>
      <ul
        ref={list}
        id={listId}
        role="listbox"
        aria-label="カメラ"
        tabIndex={-1}
        hidden={!open.value}
        aria-activedescendant={
          open.value && active.value >= 0
            ? optionId(listId, active.value)
            : undefined
        }
        data-testid="camera-filter-list"
        class="absolute top-full left-0 z-30 mt-2 max-h-[min(26rem,65vh)] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-xl bg-[#0c0f22] p-1.5 text-sm text-white shadow-2xl ring-1 ring-white/15 outline-none"
        onKeyDown$={[
          // No page scroll for the keys the list uses.
          sync$((e: KeyboardEvent) => {
            if (
              [
                "ArrowDown",
                "ArrowUp",
                "Home",
                "End",
                "PageUp",
                "PageDown",
                "Enter",
                " ",
                "Escape",
              ].includes(e.key)
            ) {
              e.preventDefault();
            }
          }),
          $((e: KeyboardEvent) => {
            if (e.isComposing) return;
            if (e.key === "Escape") void hide(true);
            else if (e.key === "Tab") void hide(false);
            else if (e.key === "Enter" || e.key === " ") {
              if (active.value >= 0) void choose(active.value);
            } else {
              const next = listboxStep(e.key, active.value, slugs.length);
              if (next === null) return;
              active.value = next;
              document
                .getElementById(optionId(listId, next))
                ?.scrollIntoView({ block: "nearest" });
            }
          }),
        ]}
      >
        {slugs.map((slug, i) => {
          const choice = i === 0 ? null : props.choices[i - 1];
          const p = slug === null ? undefined : previews?.value[slug];
          const picture = p ? (p.picture ?? p.recent.at(0) ?? null) : null;
          const selected = i === selectedIndex;
          return (
            <li
              key={slug ?? ""}
              id={optionId(listId, i)}
              role="option"
              aria-selected={selected}
              data-testid="camera-option"
              data-slug={slug ?? ""}
              class={[
                "flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5",
                i === active.value && "bg-white/10",
                // Every camera, with a line under it before the cameras.
                i === 0 &&
                  props.choices.length > 0 &&
                  "relative mb-2 after:absolute after:inset-x-2 after:-bottom-1 after:h-px after:bg-white/10",
              ]}
              onPointerMove$={() => {
                if (active.value !== i) active.value = i;
              }}
              onClick$={() => choose(i)}
            >
              <span class="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white/5 text-white/50">
                {wanted.value && picture ? (
                  <img
                    src={imageUrl(S3_BASE, picture, IMAGE_BASE, "h240")}
                    alt=""
                    width={40}
                    height={40}
                    // Only the options scrolled to, with many cameras.
                    loading="lazy"
                    decoding="async"
                    class="h-full w-full object-cover"
                  />
                ) : (
                  i === 0 && <Icon d={CAMERA_ICON} size={18} />
                )}
              </span>
              <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span
                  class={[
                    "truncate leading-snug",
                    selected && "font-semibold text-[var(--color-accent)]",
                  ]}
                >
                  {choice ? choice.name : "すべてのカメラ"}
                </span>
                {p?.kind && (
                  <span class="truncate text-xs text-white/55">
                    {CAMERA_KIND_LABELS[p.kind]}
                  </span>
                )}
              </span>
              <span class="text-white/60 tabular-nums">
                {choice ? choice.count : props.total}
              </span>
              {/* Kept in place when not chosen, so the counts line up. */}
              <span
                class={["text-[var(--color-accent)]", !selected && "invisible"]}
              >
                <Icon d="M20 6 9 17l-5-5" />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
});
