import { component$, type QRL } from "@builder.io/qwik";

/**
 * The filter bar's pill shape (tags, the camera, the sort): one height,
 * 40px on touch screens' widths.
 */
export const CHIP =
  "inline-flex min-h-10 items-center rounded-full border text-sm transition-colors sm:min-h-9";

/** A filter that is off, or on (filled with the accent). */
export const CHIP_OFF = "border-white/30 hover:border-white/70";
export const CHIP_ON =
  "border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-bg)]";

/** A chip's count, after its label (an inline component). */
export const ChipCount = (props: { count: number }) => (
  <span class="ml-1.5 tabular-nums opacity-70">{props.count}</span>
);

interface FilterChipProps {
  label: string;
  count: number;
  pressed: boolean;
  testId?: string;
  onToggle$: QRL<() => void>;
}

/** A filter that is turned on and off by pressing it (a tag). */
export const FilterChip = component$<FilterChipProps>((props) => (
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
));
