import {
  $,
  component$,
  useContext,
  useSignal,
  useTask$,
  type QRL,
} from "@builder.io/qwik";

import { CAMERA_PREVIEWS } from "./camera-link";
import { CAMERA_KIND_LABELS } from "./cameras";
import { CHIP, CHIP_OFF, CHIP_ON, ChipCount } from "./filter-chip";
import { imageUrl } from "./images";
import { CHECK_ICON, CHEVRON_ICON, StrokeIcon } from "./stroke-icon";
import { LISTBOX, optionId, stayPut, useListbox } from "./use-listbox";

const S3_BASE = import.meta.env.VITE_S3_BASE_URL;
const IMAGE_BASE = import.meta.env.VITE_IMAGE_BASE_URL;

/** The chip's icon, and every camera's in the list. */
const CAMERA_ICON =
  "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z";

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
 * cameras (with their picture and how many photos each has). The chosen
 * camera fills the chip, with a × that takes it off. The pictures come from
 * the lists the page has (cameraPreviews), at the grid's preset, once the
 * list is first opened.
 */
export const CameraFilter = component$<CameraFilterProps>((props) => {
  const previews = useContext(CAMERA_PREVIEWS, null);

  // Option 0 is every camera, then the cameras.
  const slugs = [null, ...props.choices.map((c) => c.slug)];
  const chosen = props.choices.find((c) => c.slug === props.selected);
  const selectedIndex = Math.max(0, slugs.indexOf(props.selected));

  const {
    root,
    trigger,
    list,
    listId,
    open,
    active,
    choose,
    onRootFocusOut$,
    onDocumentPointerDown$,
    onTriggerClick$,
    onTriggerKeyDown$,
    onListKeyDown$,
  } = useListbox({
    length: slugs.length,
    selected: selectedIndex,
    onChoose$: $((i: number) => props.onChange$(slugs[i] ?? null)),
  });
  // The pictures load once the list is first opened, and stay.
  const wanted = useSignal(false);
  useTask$(({ track }) => {
    if (track(open)) wanted.value = true;
  });

  return (
    <div
      ref={root}
      // On phones the chip is in a row that scrolls sideways (gallery.tsx):
      // the list opens from the filters' box around it, or the row would
      // clip it.
      class="sm:relative"
      data-testid="camera-filter"
      onFocusOut$={onRootFocusOut$}
      document:onPointerDown$={onDocumentPointerDown$}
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
          onClick$={onTriggerClick$}
          onKeyDown$={[stayPut, onTriggerKeyDown$]}
        >
          <StrokeIcon d={CAMERA_ICON} />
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
          <StrokeIcon d={CHEVRON_ICON} size={14} />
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
            <StrokeIcon d="M18 6 6 18M6 6l12 12" />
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
        class={[
          LISTBOX,
          "left-0 max-h-[min(26rem,65vh)] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto",
        ]}
        onKeyDown$={[stayPut, onListKeyDown$]}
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
                  i === 0 && <StrokeIcon d={CAMERA_ICON} size={18} />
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
                <StrokeIcon d={CHECK_ICON} />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
});
