import {
  $,
  component$,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@builder.io/qwik";
import { ALBUM_LIMITS } from "~/lib/album";
import { loadAlbumChoices, type AlbumTarget } from "~/lib/album-server";
import type { AlbumChoice } from "~/lib/db-album";
import { Thumb } from "./thumb";
import { buttonPrimary, buttonSecondary, card, field, muted } from "./ui";
import { VisibilityBadge } from "./visibility-badge";

// アルバムに追加: the albums, the last changed first, and a new one on the
// spot. A pick adds at once (undo from the page's toast); an album that
// has every photo already cannot be picked. A sheet along the bottom on
// phones, a centred dialog from sm up (like choice-picker.tsx).

type Props = {
  ids: number[];
  imageBase: string | null;
  /** Adds; true when it went through. */
  onPick$: QRL<(target: AlbumTarget) => Promise<boolean>>;
  onClose$: QRL<() => void>;
};

export const AlbumPicker = component$<Props>(
  ({ ids, imageBase, onPick$, onClose$ }) => {
    const ref = useSignal<HTMLDialogElement>();
    const albums = useSignal<AlbumChoice[] | null>(null);
    const failed = useSignal(false);
    const busy = useSignal(false);
    /** The new album's title is being typed. */
    const naming = useSignal(false);
    const titleInput = useSignal<HTMLInputElement>();
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(async () => {
      ref.value?.showModal();
      try {
        albums.value = await loadAlbumChoices(ids);
        // Nothing to pick from: straight to the new one.
        if (albums.value.length === 0) naming.value = true;
      } catch {
        failed.value = true;
      }
    });
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      track(() => naming.value);
      titleInput.value?.focus();
    });
    const pick = $(async (target: AlbumTarget) => {
      if (busy.value) return;
      busy.value = true;
      try {
        if (await onPick$(target)) ref.value?.close();
      } finally {
        busy.value = false;
      }
    });
    const row =
      "flex min-h-14 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm";

    return (
      <dialog
        ref={ref}
        aria-labelledby="album-picker-title"
        onClose$={onClose$}
        onClick$={(ev, el) => {
          if (ev.target === el) el.close();
        }}
        class={[
          "m-auto w-[min(28rem,calc(100vw-2rem))] max-w-none bg-transparent p-0 text-inherit backdrop:bg-black/40",
          "max-sm:fixed max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:m-0 max-sm:max-h-[85dvh] max-sm:w-full max-sm:overflow-y-auto",
        ]}
      >
        <div
          data-testid="album-picker"
          aria-busy={albums.value === null && !failed.value}
          class={[
            card,
            "space-y-3 p-4 max-sm:rounded-b-none max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]",
          ]}
        >
          <h2
            id="album-picker-title"
            tabIndex={-1}
            autofocus
            class="text-base font-semibold outline-none"
          >
            アルバムに追加{" "}
            <span class={["font-normal tabular-nums", muted]}>
              ({ids.length} 枚)
            </span>
          </h2>
          {naming.value ? (
            <form
              preventdefault:submit
              onSubmit$={(_, form) =>
                pick({
                  title: String(new FormData(form).get("title") ?? ""),
                })
              }
              class="flex gap-2"
            >
              <label for="album-picker-new" class="sr-only">
                新しいアルバムのタイトル
              </label>
              <input
                ref={titleInput}
                id="album-picker-new"
                name="title"
                required
                maxLength={ALBUM_LIMITS.title}
                placeholder="タイトル"
                autoComplete="off"
                enterKeyHint="done"
                class={field}
              />
              <button
                type="submit"
                disabled={busy.value}
                class={[buttonPrimary, "shrink-0"]}
              >
                作成
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick$={() => (naming.value = true)}
              class={[
                row,
                "font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800",
              ]}
            >
              <span
                aria-hidden="true"
                class="grid h-10 w-[4.4rem] shrink-0 place-items-center rounded-md bg-sky-50 text-xl text-sky-700 dark:bg-sky-950 dark:text-sky-300"
              >
                ＋
              </span>
              新しいアルバム
            </button>
          )}
          {failed.value ? (
            <p role="alert" class="text-sm text-red-700 dark:text-red-400">
              アルバムを読み込めませんでした。閉じてもう一度開いてください。
            </p>
          ) : albums.value === null ? (
            <p class={["px-2 text-sm", muted]}>読み込み中…</p>
          ) : (
            <ul class="space-y-1 sm:max-h-80 sm:overflow-y-auto">
              {albums.value.map((a) => {
                const all = a.has === ids.length;
                return (
                  <li key={a.id}>
                    <button
                      type="button"
                      disabled={busy.value || all}
                      onClick$={() => pick({ albumId: a.id })}
                      class={[
                        row,
                        all
                          ? "opacity-60"
                          : "hover:bg-zinc-100 dark:hover:bg-zinc-800",
                      ]}
                    >
                      {a.cover ? (
                        <Thumb
                          file={a.cover.file}
                          platform={a.cover.platform}
                          rotation={a.cover.rotation}
                          imageBase={imageBase}
                          variant="list"
                          class="h-10 rounded-md"
                        />
                      ) : (
                        <span class="h-10 w-[4.4rem] shrink-0 rounded-md bg-zinc-100 dark:bg-zinc-800" />
                      )}
                      <span class="min-w-0 flex-1">
                        <span class="block truncate font-medium">
                          {a.title}
                        </span>
                        <span class={["block text-xs tabular-nums", muted]}>
                          {a.count} 枚
                          {a.has > 0 &&
                            (all ? "・追加済み" : `・${a.has} 枚は追加済み`)}
                        </span>
                      </span>
                      <VisibilityBadge visibility={a.visibility} compact />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div class="flex justify-end">
            <button
              type="button"
              onClick$={() => ref.value?.close()}
              class={[buttonSecondary, "max-sm:w-full"]}
            >
              キャンセル
            </button>
          </div>
        </div>
      </dialog>
    );
  },
);
