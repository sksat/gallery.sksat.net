import { $, component$, type QRL } from "@builder.io/qwik";

import { CHIP, CHIP_BUTTON } from "./filter-chip";
import { SORT_KINDS, SORT_LABELS, type SortKind } from "./sort";
import { CHECK_ICON, CHEVRON_ICON, StrokeIcon } from "./stroke-icon";
import { LISTBOX, optionId, stayPut, useListbox } from "./use-listbox";

interface SortMenuProps {
  kind: SortKind;
  /** Also "random" again: a new order. */
  onChange$: QRL<(kind: SortKind) => void>;
}

/**
 * The list's order: a button that opens the orders. While it is random, the
 * button has a second part that shuffles again.
 */
export const SortMenu = component$<SortMenuProps>((props) => {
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
    length: SORT_KINDS.length,
    selected: SORT_KINDS.indexOf(props.kind),
    onChoose$: $((i: number) => props.onChange$(SORT_KINDS[i])),
  });
  const random = props.kind === "random";

  return (
    <div
      ref={root}
      class="relative"
      onFocusOut$={onRootFocusOut$}
      document:onPointerDown$={onDocumentPointerDown$}
    >
      <div class={[CHIP, CHIP_BUTTON, "items-stretch! whitespace-nowrap"]}>
        <button
          ref={trigger}
          type="button"
          data-testid="sort-button"
          aria-haspopup="listbox"
          aria-expanded={open.value}
          aria-controls={listId}
          class={[
            "flex items-center gap-1.5 rounded-l-full pr-2 pl-3 hover:bg-white/10",
            !random && "rounded-r-full",
          ]}
          onClick$={onTriggerClick$}
          onKeyDown$={[stayPut, onTriggerKeyDown$]}
        >
          {/* Two arrows, up and down: an order. */}
          <StrokeIcon d="M7 5v14M4 8l3-3 3 3M17 19V5M14 16l3 3 3-3" />
          <span class="sr-only">並び順: </span>
          <span>{SORT_LABELS[props.kind]}</span>
          <StrokeIcon d={CHEVRON_ICON} size={14} />
        </button>
        {random && (
          <button
            type="button"
            data-testid="reshuffle"
            aria-label="シャッフル"
            title="シャッフル"
            class="flex w-10 items-center justify-center rounded-r-full border-l border-white/30 pr-0.5 hover:bg-white/10"
            onClick$={() => props.onChange$("random")}
          >
            {/* Shuffle arrows */}
            <StrokeIcon
              d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"
              size={17}
            />
          </button>
        )}
      </div>
      <ul
        ref={list}
        id={listId}
        role="listbox"
        aria-label="並び順"
        tabIndex={-1}
        hidden={!open.value}
        aria-activedescendant={
          open.value ? optionId(listId, active.value) : undefined
        }
        class={[LISTBOX, "right-0 w-44"]}
        onKeyDown$={[stayPut, onListKeyDown$]}
      >
        {SORT_KINDS.map((kind, i) => {
          const selected = kind === props.kind;
          return (
            <li
              key={kind}
              id={optionId(listId, i)}
              role="option"
              aria-selected={selected}
              class={[
                "flex min-h-11 cursor-pointer items-center justify-between rounded-lg px-2.5",
                i === active.value && "bg-white/10",
                selected && "font-semibold text-[var(--color-accent)]",
              ]}
              onPointerMove$={() => {
                if (active.value !== i) active.value = i;
              }}
              onClick$={() => choose(i)}
            >
              {SORT_LABELS[kind]}
              {selected && <StrokeIcon d={CHECK_ICON} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
});
