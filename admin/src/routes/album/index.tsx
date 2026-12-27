import {
  component$,
  useSignal,
  useTask$,
  useVisibleTask$,
} from "@builder.io/qwik";
import {
  Form,
  Link,
  routeAction$,
  routeLoader$,
  z,
  zod$,
  type DocumentHead,
} from "@builder.io/qwik-city";
import { formatPeriod } from "@shared/album/album";
import { MissingBindingError } from "~/components/missing-binding-error";
import { StatePanel } from "~/components/state-panel";
import { SubmitButton } from "~/components/submit-button";
import { Thumb } from "~/components/thumb";
import { Toast, type ToastState } from "~/components/toast";
import {
  buttonPrimary,
  buttonSecondary,
  card,
  field,
  label,
  muted,
} from "~/components/ui";
import { VisibilityBadge } from "~/components/visibility-badge";
import { ALBUM_LIMITS, validateAlbumTitle } from "~/lib/album";
import { createAlbum, listAlbums, type AlbumListItem } from "~/lib/db-album";
import { getDB, getImageBase } from "~/lib/env";

type AlbumListResult =
  | { kind: "ok"; albums: AlbumListItem[]; imageBase: string | null }
  | { kind: "missing-binding" };

export const useAlbumList = routeLoader$<AlbumListResult>(
  async ({ platform, status }) => {
    let db: D1Database;
    try {
      db = getDB(platform);
    } catch (err) {
      console.error("/album loader: getDB failed:", err);
      status(500);
      return { kind: "missing-binding" };
    }
    return {
      kind: "ok",
      albums: await listAlbums(db),
      imageBase: getImageBase(platform),
    };
  },
);

export const useCreateAlbum = routeAction$(
  async (data, { platform, fail, redirect }) => {
    const v = validateAlbumTitle(data.title);
    if (!v.ok) return fail(400, { message: v.error });
    const { id } = await createAlbum(getDB(platform), { title: v.value });
    throw redirect(302, `/album/${id}/`);
  },
  zod$({ title: z.string().max(1000) }),
);

export default component$(() => {
  const data = useAlbumList();
  const create = useCreateAlbum();
  const naming = useSignal(false);
  const titleInput = useSignal<HTMLInputElement>();
  const toast = useSignal<ToastState | null>(null);
  useTask$(({ track }) => {
    const v = track(() => create.value);
    if (v?.failed) {
      toast.value = {
        tone: "error",
        message: v.message ?? "作成できませんでした",
      };
    }
  });
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (track(() => naming.value)) titleInput.value?.focus();
  });
  if (data.value.kind === "missing-binding") {
    return <MissingBindingError backHref="/" />;
  }
  const { albums, imageBase } = data.value;

  return (
    <div class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-2xl font-bold tracking-tight sm:text-3xl">
          アルバム <span class={["font-normal", muted]}>({albums.length})</span>
        </h1>
        {!naming.value && (
          <button
            type="button"
            onClick$={() => (naming.value = true)}
            class={buttonPrimary}
          >
            アルバムを作成
          </button>
        )}
      </div>

      {naming.value && (
        <Form
          action={create}
          aria-busy={create.isRunning}
          class={[card, "flex flex-wrap items-end gap-2 p-4"]}
        >
          <div class="min-w-48 flex-1 max-sm:basis-full">
            <label for="new-album-title" class={label}>
              タイトル
            </label>
            <input
              ref={titleInput}
              id="new-album-title"
              name="title"
              required
              maxLength={ALBUM_LIMITS.title}
              autoComplete="off"
              enterKeyHint="done"
              class={field}
            />
          </div>
          <button
            type="button"
            onClick$={() => (naming.value = false)}
            class={[buttonSecondary, "max-sm:flex-1"]}
          >
            キャンセル
          </button>
          <SubmitButton
            running={create.isRunning}
            class={[buttonPrimary, "max-sm:flex-1"]}
          >
            作成
          </SubmitButton>
        </Form>
      )}

      {albums.length === 0 ? (
        <StatePanel tone="empty" level={2} title="アルバムはまだありません" />
      ) : (
        <ul class="grid gap-4 min-[440px]:grid-cols-2 md:grid-cols-3">
          {albums.map((a) => {
            const hidden = a.notShown.reduce((n, r) => n + r.count, 0);
            return (
              <li
                key={a.id}
                data-testid="album-card"
                class={[card, "relative overflow-hidden"]}
              >
                <span class="relative block">
                  {a.cover ? (
                    <Thumb
                      file={a.cover.file}
                      platform={a.cover.platform}
                      rotation={a.cover.rotation}
                      imageBase={imageBase}
                      variant="list"
                      class="w-full"
                    />
                  ) : (
                    <span class="block aspect-video w-full bg-zinc-100 dark:bg-zinc-800" />
                  )}
                  <VisibilityBadge
                    visibility={a.visibility}
                    class="absolute top-2 left-2 shadow-sm"
                  />
                </span>
                <div class="space-y-0.5 p-3 text-sm">
                  <Link
                    prefetch="js"
                    href={`/album/${a.id}/`}
                    class="line-clamp-2 font-semibold after:absolute after:inset-0 after:content-['']"
                  >
                    {a.title}
                  </Link>
                  <p class={["flex flex-wrap gap-x-3 text-xs", muted]}>
                    {a.first && <span>{formatPeriod(a.first, a.last)}</span>}
                    <span class="tabular-nums">
                      {a.count} 枚
                      {a.visibility !== "private" &&
                        hidden > 0 &&
                        ` (公開サイトでは ${a.shown} 枚)`}
                    </span>
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Toast toast={toast} />
    </div>
  );
});

export const head: DocumentHead = { title: "アルバム — Admin" };
