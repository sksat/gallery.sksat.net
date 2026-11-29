import {
  $,
  component$,
  sync$,
  useComputed$,
  useSignal,
  type QRL,
  type Signal,
} from "@builder.io/qwik";
import { suggestTags } from "~/lib/tag-suggest";
import { field } from "./ui";
import { VisibilityIcon } from "./visibility-style";

// The box a tag is typed into, everywhere in the admin (the edit page's
// tag editor, the batch タグと撮影データ dialog, a camera's tags): while
// typing, the site's tags that look like it (lib/tag-suggest.ts) are listed
// under it, as a WAI-ARIA combobox (list autocomplete).
//
// ↑↓ move through the list, Enter (or Tab) takes the one marked, Esc
// closes it; a tap or click takes one. When what is typed is a site's tag
// but for case, width, kana or spacing, that tag is marked already, so
// Enter takes its spelling; Esc, then Enter (or the box's own button) keeps
// what is typed, as a new tag. Enter with nothing marked takes what is
// typed. Whatever is taken goes to `onCommit$`, which adds it.

export type ComboTag = { name: string; public: boolean; count?: number };

export const TagCombobox = component$<{
  id: string;
  /** The site's tags, as the page loaded them. */
  tags: ComboTag[];
  /** Names not to offer (already there). */
  skip?: string[];
  /** What is typed (the parent's; kept in step with the box). */
  draft: Signal<string>;
  inputRef: Signal<HTMLInputElement | undefined>;
  onCommit$: QRL<(name: string) => void>;
  name?: string;
  required?: boolean;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  class?: string;
}>((props) => {
  const { id, draft, inputRef, onCommit$ } = props;
  const listId = `${id}-list`;
  const focused = useSignal(false);
  /** Closed with Esc, until something more is typed. */
  const dismissed = useSignal(false);
  /** Marked with ↑↓ (null: the default, see `active`). */
  const moved = useSignal<number | null>(null);

  const list = useComputed$(() =>
    suggestTags(draft.value, props.tags, { skip: props.skip ?? [] }),
  );
  const open = focused.value && !dismissed.value && list.value.length > 0;
  const active = !open
    ? -1
    : moved.value !== null && moved.value < list.value.length
      ? moved.value
      : list.value[0].match === "same"
        ? 0
        : -1;
  const take = $((name: string) => {
    moved.value = null;
    dismissed.value = false;
    return onCommit$(name);
  });

  const mark = $((i: number) => {
    moved.value = i;
    // Keep the marked one in sight when the list scrolls.
    requestAnimationFrame(() =>
      document
        .getElementById(`${id}-option-${i}`)
        ?.scrollIntoView({ block: "nearest" }),
    );
  });

  return (
    <div class="relative min-w-0 flex-1">
      <input
        id={id}
        ref={inputRef}
        name={props.name}
        required={props.required}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open ? "true" : "false"}
        aria-controls={listId}
        aria-activedescendant={
          active >= 0 ? `${id}-option-${active}` : undefined
        }
        aria-invalid={props.invalid ? "true" : undefined}
        aria-describedby={props.describedBy}
        placeholder={props.placeholder}
        value={draft.value}
        maxLength={200}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellcheck={false}
        enterKeyHint="done"
        // What was typed when the list was last drawn (see the Esc below).
        data-drawn={draft.value}
        // The one marked stays marked while the focus leaves (Tab takes
        // it, perhaps after the focus has moved on).
        onFocus$={() => {
          focused.value = true;
          moved.value = null;
        }}
        onBlur$={() => (focused.value = false)}
        // (Not bind:value, which this handler would replace.)
        onInput$={(_, el) => {
          draft.value = el.value;
          dismissed.value = false;
          moved.value = null;
        }}
        onKeyDown$={[
          sync$((e: KeyboardEvent, el: HTMLInputElement) => {
            if (e.isComposing || e.keyCode === 229) return;
            const expanded = el.getAttribute("aria-expanded") === "true";
            // Enter takes a tag instead of sending the form; with the
            // list open, ↑↓ move in it and Esc closes only it (not a
            // dialog around it), also while what was just typed may be
            // opening it.
            const listEsc =
              e.key === "Escape" &&
              (expanded || el.value !== el.getAttribute("data-drawn"));
            if (
              e.key === "Enter" ||
              (expanded && (e.key === "ArrowDown" || e.key === "ArrowUp")) ||
              listEsc
            ) {
              e.preventDefault();
            }
            if (listEsc) e.stopPropagation();
          }),
          $((e: KeyboardEvent, el: HTMLInputElement) => {
            if (e.isComposing || e.keyCode === 229) return;
            // From the box and the signals as they are now, not as last
            // rendered: a key may come before the list is drawn again.
            const now = suggestTags(el.value, props.tags, {
              skip: props.skip ?? [],
            });
            const n = now.length;
            const shown = !dismissed.value && n > 0;
            const m = moved.value;
            const at = !shown
              ? -1
              : m !== null && m < n
                ? m
                : now[0].match === "same"
                  ? 0
                  : -1;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              if (n === 0) return;
              const down = e.key === "ArrowDown";
              // ↓ opens it again after Esc.
              if (!shown && !down) return;
              dismissed.value = false;
              void mark(
                at < 0 ? (down ? 0 : n - 1) : (at + (down ? 1 : n - 1)) % n,
              );
            } else if (e.key === "Escape") {
              if (shown) {
                dismissed.value = true;
                moved.value = null;
              } else if (e.defaultPrevented) {
                // Kept from a dialog around it for a list that, as it
                // turns out, was not opening: the dialog's Esc after all.
                (
                  el.closest("dialog") as
                    (HTMLDialogElement & { requestClose?: () => void }) | null
                )?.requestClose?.();
              }
            } else if (e.key === "Enter") {
              void take(at >= 0 ? now[at].name : el.value);
            } else if (e.key === "Tab" && at >= 0) {
              void take(now[at].name);
            }
          }),
        ]}
        class={[field, props.class]}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label="タグの候補"
        data-testid="tag-suggestions"
        hidden={!open}
        class="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-lg border border-zinc-200 bg-white py-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
      >
        {open &&
          list.value.map((t, i) => (
            <li
              key={t.name}
              id={`${id}-option-${i}`}
              role="option"
              aria-selected={i === active ? "true" : "false"}
              data-tag={t.name}
              // Keep the focus (and a phone's keyboard) in the box.
              preventdefault:mousedown
              onClick$={() => {
                void take(t.name);
                inputRef.value?.focus();
              }}
              class={[
                "flex min-h-11 cursor-pointer items-center gap-2 px-3 text-base text-zinc-900 sm:min-h-10 sm:text-sm dark:text-zinc-100",
                i === active
                  ? "bg-sky-100 dark:bg-sky-900"
                  : "hover:bg-zinc-100 dark:hover:bg-zinc-800",
              ]}
            >
              <span class="min-w-0 flex-1 truncate">{t.name}</span>
              {!t.public && (
                <span class="inline-flex shrink-0 items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
                  <VisibilityIcon visibility="private" class="size-3.5" />
                  非公開タグ
                </span>
              )}
            </li>
          ))}
      </ul>
    </div>
  );
});
