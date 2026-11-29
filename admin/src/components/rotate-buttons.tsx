import { component$, type QRL } from "@builder.io/qwik";
import { ROTATE_KEYS } from "~/lib/review-keys";
import { ROTATE_ACTIONS } from "./photo-actions";

// 左に回転 / 右に回転 (0022): a pair of buttons with a turning arrow each
// (the actions of photo-actions.ts), on the edit page under the photo, in
// its full-screen viewer, and in the Files view's selection bar. A turn is a quarter, from the
// photo's own rotation; the caller carries it out (and offers 元に戻す).

type Props = {
  onRotate$: QRL<(by: -90 | 90) => unknown>;
  disabled?: boolean;
  /** Each button's look (the caller's toolbar or bar style). */
  class?: string;
  /** The arrows' size. */
  iconClass?: string;
  /** The labels' (e.g. read out only, where the arrows are enough). */
  labelClass?: string;
  /** Show and announce the viewer's keys (R / Shift+R, review-keys.ts). */
  shortcuts?: boolean;
};

/** A turning arrow: anticlockwise for the left, mirrored for the right. */
export const RotateIcon = ({
  dir,
  class: cls = "size-4",
}: {
  dir: "left" | "right";
  class?: string;
}) => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    class={["shrink-0", dir === "right" && "-scale-x-100", cls]}
  >
    <path d="M4.5 9.5a6 6 0 1 0 1.8-4.3L4 7.5" />
    <path d="M4 3.5v4h4" />
  </svg>
);

export const RotateButtons = component$<Props>(
  ({ onRotate$, disabled, class: cls, iconClass, labelClass, shortcuts }) => (
    <>
      {ROTATE_ACTIONS.map((a) => {
        const dir = a.command.by < 0 ? "left" : "right";
        const keys = shortcuts ? ROTATE_KEYS[dir] : undefined;
        return (
          <button
            key={a.id}
            type="button"
            disabled={disabled}
            title={
              labelClass ? (keys ? `${a.label} (${keys})` : a.label) : undefined
            }
            aria-keyshortcuts={keys}
            onClick$={() => onRotate$(a.command.by)}
            class={cls}
          >
            <RotateIcon dir={dir} class={iconClass} />
            <span class={labelClass}>{a.label}</span>
            {keys && (
              // The keys, for devices with a keyboard.
              <kbd
                aria-hidden="true"
                class="hidden rounded border border-current/40 px-1 text-[10px] leading-4 opacity-80 pointer-fine:inline"
              >
                {keys === "Shift+R" ? "⇧R" : keys}
              </kbd>
            )}
          </button>
        );
      })}
    </>
  ),
);
