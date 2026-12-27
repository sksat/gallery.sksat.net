import { $, sync$, useId, useSignal, type QRL } from "@builder.io/qwik";
import { listboxStep } from "./listbox";

/** The look of the list a button opens. */
export const LISTBOX =
  "absolute top-full z-30 mt-2 rounded-xl bg-[#0c0f22] p-1.5 text-sm text-white shadow-2xl ring-1 ring-white/15 outline-none";

/**
 * No page scroll for the keys the button (the arrows) and the list use. Apart
 * from useListbox's handlers: Qwik cannot serialize a sync$ a hook returns.
 */
export const stayPut = sync$((e: KeyboardEvent, el: Element) => {
  const keys = ["ArrowDown", "ArrowUp"];
  if (el.role === "listbox")
    keys.push("Home", "End", "PageUp", "PageDown", "Enter", " ", "Escape");
  if (keys.includes(e.key)) e.preventDefault();
});

/** The id of the list's option `i`. */
export const optionId = (list: string, i: number) => `${list}-${i}`;

/**
 * A button that opens a list to choose one option from, like a select:
 * arrows, Home/End, Enter/Space, Esc, and a click or tap. Give `root` to
 * the element around both, `trigger` to the button and `list` to the
 * listbox, each with its handlers. The key handlers go after `stayPut`.
 */
export const useListbox = (options: {
  length: number;
  selected: number;
  /** An option other than the selected one was chosen. */
  onChoose$: QRL<(i: number) => unknown>;
}) => {
  const { length, selected, onChoose$ } = options;
  const uid = useId();
  const listId = `listbox-${uid}`;
  const root = useSignal<HTMLElement>();
  const trigger = useSignal<HTMLButtonElement>();
  const list = useSignal<HTMLElement>();
  const open = useSignal(false);
  const active = useSignal(-1);

  const show = $(() => {
    active.value = selected;
    open.value = true;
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
    if (i !== selected) await onChoose$(i);
  });

  return {
    listId,
    root,
    trigger,
    list,
    open,
    active,
    choose,
    onRootFocusOut$: $((e: FocusEvent) => {
      const to = e.relatedTarget as Node | null;
      if (open.value && to && !root.value?.contains(to)) void hide(false);
    }),
    /** A click or tap anywhere else closes the list. */
    onDocumentPointerDown$: $((e: PointerEvent) => {
      const t = e.target as Node | null;
      if (open.value && t && !root.value?.contains(t)) void hide(false);
    }),
    onTriggerClick$: $(() => (open.value ? hide(true) : show())),
    /** The arrows open the list, as on a select. */
    onTriggerKeyDown$: $((e: KeyboardEvent) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") void show();
    }),
    onListKeyDown$: $((e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") void hide(true);
      else if (e.key === "Tab") void hide(false);
      else if (e.key === "Enter" || e.key === " ") {
        if (active.value >= 0) void choose(active.value);
      } else {
        const next = listboxStep(e.key, active.value, length);
        if (next === null) return;
        active.value = next;
        document
          .getElementById(optionId(listId, next))
          ?.scrollIntoView({ block: "nearest" });
      }
    }),
  };
};
