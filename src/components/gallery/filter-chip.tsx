import type { PropsOf } from "@builder.io/qwik";

/**
 * The filter bar's pill shape (tags, the camera): one height,
 * 40px on touch screens' widths.
 */
export const CHIP =
  "inline-flex min-h-10 items-center rounded-full border text-sm transition-colors sm:min-h-9";

/** A filter that is off, or on (filled with the accent). */
export const CHIP_OFF = "border-transparent bg-white/[0.09] hover:bg-white/15";
export const CHIP_ON =
  "border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-bg)]";

/** A button beside the filters: as big, with a border to tell it apart. */
export const CHIP_BUTTON =
  "border-white/30 bg-white/[0.09] hover:border-white/70 hover:bg-white/15";

/** A chip's count, after its label (an inline component). */
export const ChipCount = (props: { count: number }) => (
  <span class="ml-1.5 tabular-nums opacity-70">{props.count}</span>
);

interface FilterChipProps {
  label: string;
  count: number;
  pressed: boolean;
  testId?: string;
  onToggle$: PropsOf<"button">["onClick$"];
}

/**
 * A filter that is turned on and off by pressing it (a tag). An inline
 * component too: as a component$, Qwik (1.20) stopped updating its count
 * once it had rendered again with the same one (a tag was pressed).
 */
export const FilterChip = (props: FilterChipProps) => (
  <button
    type="button"
    data-testid={props.testId}
    aria-pressed={props.pressed}
    onClick$={props.onToggle$}
    class={[CHIP, "px-3.5", props.pressed ? CHIP_ON : CHIP_OFF]}
  >
    {props.label}
    <ChipCount count={props.count} />
  </button>
);
