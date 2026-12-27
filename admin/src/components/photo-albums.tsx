import {
  $,
  component$,
  useSignal,
  type QRL,
  type Signal,
} from "@builder.io/qwik";
import { Link } from "@builder.io/qwik-city";
import { albumAddedMessage, type AlbumUndo } from "~/lib/album";
import {
  addPhotosToAlbum,
  loadPhotoAlbums,
  removePhotoFromAlbum,
} from "~/lib/album-server";
import type { PhotoAlbum } from "~/lib/db-album";
import type { ToastState } from "./toast";
import { AlbumPicker } from "./album-picker";
import { buttonSecondary, card, muted } from "./ui";
import { VisibilityBadge } from "./visibility-badge";

// The edit page's アルバム: the albums the photo is in, each a link with ×
// to take it out, and アルバムに追加…. Applied at once, apart from the
// form's 保存, and undone from the page's toast.

type Props = {
  photoId: number;
  albums: Signal<PhotoAlbum[]>;
  imageBase: string | null;
  /** Shows the page's toast, with the undo it offers. */
  onDone$: QRL<(toast: ToastState, undo: AlbumUndo | null) => void>;
};

export const PhotoAlbums = component$<Props>(
  ({ photoId, albums, imageBase, onDone$ }) => {
    const picking = useSignal(false);
    const busy = useSignal(false);
    const failed = $((message: string) =>
      onDone$({ tone: "error", message }, null),
    );
    return (
      <section
        aria-labelledby="photo-albums"
        data-testid="photo-albums"
        class={[card, "flex flex-wrap items-center gap-2 p-4 sm:px-6"]}
      >
        <h2 id="photo-albums" class="mr-1 text-sm font-semibold">
          アルバム
        </h2>
        {albums.value.length === 0 ? (
          <span class={["text-sm", muted]}>なし</span>
        ) : (
          <ul class="contents">
            {albums.value.map((a) => (
              <li
                key={a.id}
                class="inline-flex max-w-full items-center rounded-full bg-zinc-100 pl-1.5 text-sm dark:bg-zinc-800"
              >
                <VisibilityBadge visibility={a.visibility} compact />
                <Link
                  prefetch="js"
                  href={`/album/${a.id}/`}
                  class="inline-flex min-h-11 min-w-0 items-center px-2 font-medium underline-offset-4 hover:underline sm:min-h-8"
                >
                  <span class="truncate">{a.title}</span>
                </Link>
                <button
                  type="button"
                  disabled={busy.value}
                  aria-label={`『${a.title}』から外す`}
                  title="アルバムから外す"
                  onClick$={async () => {
                    busy.value = true;
                    try {
                      const undo = await removePhotoFromAlbum(a.id, photoId);
                      albums.value = albums.value.filter((x) => x.id !== a.id);
                      await onDone$(
                        {
                          tone: "success",
                          message: `『${a.title}』から外しました。`,
                          actionLabel: "元に戻す",
                        },
                        undo,
                      );
                    } catch {
                      await failed("アルバムから外せませんでした");
                    } finally {
                      busy.value = false;
                    }
                  }}
                  class="grid size-11 shrink-0 place-items-center rounded-full text-zinc-500 hover:bg-zinc-200 sm:size-8 dark:hover:bg-zinc-700"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick$={() => (picking.value = true)}
          class={[buttonSecondary, "ml-auto max-sm:w-full"]}
        >
          アルバムに追加…
        </button>
        {picking.value && (
          <AlbumPicker
            ids={[photoId]}
            imageBase={imageBase}
            onClose$={() => (picking.value = false)}
            onPick$={async (target) => {
              const r = await addPhotosToAlbum(target, [photoId]).catch(
                () => null,
              );
              if (!r?.ok) {
                await failed(r?.error ?? "アルバムに追加できませんでした");
                return false;
              }
              albums.value = await loadPhotoAlbums(photoId);
              await onDone$(
                {
                  tone: "success",
                  message: albumAddedMessage(
                    r.title,
                    r.added,
                    "title" in target,
                  ),
                  actionLabel: "元に戻す",
                },
                r.undo,
              );
              return true;
            }}
          />
        )}
      </section>
    );
  },
);
