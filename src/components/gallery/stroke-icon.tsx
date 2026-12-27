/** A 24×24 stroke icon of one path (an inline component). */
export const StrokeIcon = ({ d, size = 16 }: { d: string; size?: number }) => (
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

/** On a button that opens a list. */
export const CHEVRON_ICON = "m6 9 6 6 6-6";
/** The chosen option. */
export const CHECK_ICON = "M20 6 9 17l-5-5";
