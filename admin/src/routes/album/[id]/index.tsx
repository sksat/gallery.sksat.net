import { $, component$, useSignal, useTask$ } from "@builder.io/qwik";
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
import { AlbumGrid } from "~/components/album-grid";
import { MissingBindingError } from "~/components/missing-binding-error";
import { StatePanel } from "~/components/state-panel";
import { SubmitButton } from "~/components/submit-button";
import { Toast, type ToastState } from "~/components/toast";
import {
  backLink,
  buttonPrimary,
  buttonSecondary,
  card,
  field,
  label,
  link,
  muted,
  textarea,
  VISIBILITY_LABELS,
} from "~/components/ui";
import {
  VISIBILITY_STYLE,
  VisibilityIcon,
} from "~/components/visibility-style";
import {
  ALBUM_LIMITS,
  albumShown,
  NOT_SHOWN_LABELS,
  validateAlbumDescription,
  validateAlbumTitle,
  type AlbumUndo,
} from "~/lib/album";
import { albumUndoSchema } from "~/lib/album-server";
import {
  deleteAlbum,
  editAlbum,
  getAlbum,
  moveInAlbum,
  removeFromAlbum,
  sortAlbumByTaken,
  undoAlbum,
  type AlbumDetail,
  type AlbumPhoto,
} from "~/lib/db-album";
import { getDB, getImageBase } from "~/lib/env";
import { publicAlbumUrl } from "~/lib/format";
import { VISIBILITIES, type Visibility } from "~/lib/types";

type AlbumResult =
  | { kind: "ok"; album: AlbumDetail; imageBase: string | null }
  | { kind: "missing-binding" }
  | { kind: "not-found" };

const albumId = (raw: string): number | null => {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
};

export const useAlbum = routeLoader$<AlbumResult>(
  async ({ platform, params, status, method }) => {
    let db: D1Database;
    try {
      db = getDB(platform);
    } catch (err) {
      console.error("/album/[id] loader: getDB failed:", err);
      status(500);
      return { kind: "missing-binding" };
    }
    const id = albumId(params.id);
    const album = id === null ? null : await getAlbum(db, id);
    if (!album) {
      // (After its own deletion the page stays, to offer the undo.)
      if (method === "GET") status(404);
      return { kind: "not-found" };
    }
    return { kind: "ok", album, imageBase: getImageBase(platform) };
  },
);

const GONE = { message: "アルバムがありません" };

type Changed = { ok: true; message: string; undo: AlbumUndo };

/** Its title, description and visibility. */
export const useEditAlbum = routeAction$(
  async (data, { platform, params, fail }) => {
    const title = validateAlbumTitle(data.title);
    if (!title.ok) return fail(400, { message: title.error });
    const description = validateAlbumDescription(data.description);
    if (!description.ok) return fail(400, { message: description.error });
    const id = albumId(params.id);
    const undo =
      id === null
        ? null
        : await editAlbum(getDB(platform), id, {
            title: title.value,
            description: description.value,
            visibility: data.visibility,
          });
    if (!undo) return fail(404, GONE);
    return {
      ok: true,
      message: "保存しました。",
      undo,
    } satisfies Changed;
  },
  zod$({
    title: z.string().max(1000),
    description: z.string().max(20_000),
    visibility: z.enum(VISIBILITIES),
  }),
);

const ids = z.array(z.number().int().positive()).max(10_000);

/** Its photos: taken out, reordered, or one as the cover; or all of it. */
export const useChangeAlbum = routeAction$(
  async (data, { platform, params, fail }) => {
    const id = albumId(params.id);
    if (id === null) return fail(404, GONE);
    const db = getDB(platform);
    switch (data.kind) {
      case "cover": {
        const undo = await editAlbum(db, id, { coverId: data.photo });
        if (!undo) return fail(404, GONE);
        return {
          ok: true,
          message: "表紙を変えました。",
          undo,
        } satisfies Changed;
      }
      case "remove": {
        const rows = await removeFromAlbum(db, id, data.ids);
        return {
          ok: true,
          message: `${rows.length} 枚をアルバムから外しました。`,
          undo: { kind: "remove", albumId: id, rows },
        } satisfies Changed;
      }
      case "move": {
        const undo = await moveInAlbum(db, id, data.ids, data.before);
        if (!undo) return fail(404, GONE);
        return {
          ok: true,
          message: "並べ替えました。",
          undo,
        } satisfies Changed;
      }
      case "sort": {
        const undo =
          data.sort === "taken"
            ? await sortAlbumByTaken(db, id)
            : await moveInAlbum(db, id, [], null);
        if (!undo) return fail(404, GONE);
        return {
          ok: true,
          message: "並び順を変えました。",
          undo,
        } satisfies Changed;
      }
      case "delete": {
        const album = await deleteAlbum(db, id);
        if (!album) return fail(404, GONE);
        return {
          ok: true,
          message: `アルバム『${album.title}』を削除しました。写真は残っています。`,
          undo: { kind: "delete", album },
        } satisfies Changed;
      }
    }
  },
  zod$(
    z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("cover"),
        photo: z.number().int().positive(),
      }),
      z.object({ kind: z.literal("remove"), ids }),
      z.object({
        kind: z.literal("move"),
        ids,
        before: z.number().int().positive().nullable(),
      }),
      z.object({ kind: z.literal("sort"), sort: z.enum(["taken", "manual"]) }),
      z.object({ kind: z.literal("delete") }),
    ]),
  ),
);

export const useUndoAlbum = routeAction$(
  async (data, { platform, fail }) => {
    const r = await undoAlbum(getDB(platform), data.undo as AlbumUndo);
    return r.ok ? { ok: true } : fail(409, { message: r.error });
  },
  zod$({ undo: albumUndoSchema }),
);

/** What each visibility means for an album. */
const VISIBILITY_HELP: Record<Visibility, string> = {
  private: "公開サイトでは開けません。",
  unlisted: "URL を知っていれば開けます。限定公開の写真も表示します。",
  public: "公開サイトのアルバム一覧に出ます。公開の写真だけを表示します。",
};

/** The fields; apart, so that a re-render never undoes what is typed. */
const AlbumFields = component$<{
  album: AlbumDetail;
  visibility: { value: Visibility };
}>(({ album, visibility }) => (
  <>
    <div>
      <label for="album-title" class={label}>
        タイトル
      </label>
      <input
        key={album.title}
        id="album-title"
        name="title"
        value={album.title}
        required
        maxLength={ALBUM_LIMITS.title}
        autoComplete="off"
        class={field}
      />
    </div>
    <div>
      <label for="album-description" class={label}>
        説明
      </label>
      <textarea
        key={album.description ?? ""}
        id="album-description"
        name="description"
        value={album.description ?? ""}
        maxLength={ALBUM_LIMITS.description}
        class={textarea}
      />
    </div>
    <fieldset>
      <legend class={label}>公開範囲</legend>
      <div class="grid gap-2 sm:grid-cols-3">
        {VISIBILITIES.map((v) => (
          <label
            key={v}
            class={[
              "flex cursor-pointer gap-2 rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800",
              VISIBILITY_STYLE[v].card,
            ]}
          >
            <input
              type="radio"
              name="visibility"
              value={v}
              checked={visibility.value === v}
              onChange$={() => (visibility.value = v)}
              class="mt-0.5"
            />
            <span>
              <span
                class={[
                  "flex items-center gap-1.5 font-medium",
                  VISIBILITY_STYLE[v].accent,
                ]}
              >
                <VisibilityIcon visibility={v} />
                {VISIBILITY_LABELS[v]}
              </span>
              <span class={["block text-xs", muted]}>{VISIBILITY_HELP[v]}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  </>
));

export default component$(() => {
  const data = useAlbum();
  const edit = useEditAlbum();
  const change = useChangeAlbum();
  const undoAction = useUndoAlbum();
  const toast = useSignal<ToastState | null>(null);
  const last = useSignal<AlbumUndo | null>(null);
  const picked = useSignal<number[]>([]);
  /** The visibility chosen, saved or not: the notice below goes by it. */
  const visibility = useSignal<Visibility>("private");
  /** The grid's photos. Not `data.value.album.photos`: Qwik reads a prop's
   *  expression again, and after a deletion there is no album. */
  const photos = useSignal<AlbumPhoto[]>([]);
  const coverNow = useSignal<number | null>(null);
  useTask$(({ track }) => {
    const d = track(() => data.value);
    if (d.kind !== "ok") return;
    photos.value = d.album.photos;
    coverNow.value = d.album.coverNow;
    visibility.value = d.album.visibility;
    const left = new Set(d.album.photos.map((p) => p.id));
    picked.value = picked.value.filter((id) => left.has(id));
  });

  const report = $(
    (v: { failed?: boolean; message?: string; undo?: AlbumUndo }): boolean => {
      if (v.failed) {
        toast.value = {
          tone: "error",
          message: v.message ?? "変更できませんでした",
        };
        return false;
      }
      // (Saved as it was: nothing to undo.)
      const same =
        v.undo?.kind === "edit" && Object.keys(v.undo.before).length === 0;
      last.value = same ? null : (v.undo ?? null);
      toast.value = {
        tone: "success",
        message: v.message ?? "",
        actionLabel: last.value ? "元に戻す" : undefined,
      };
      return true;
    },
  );
  useTask$(async ({ track }) => {
    const v = track(() => edit.value);
    if (v) await report(v);
  });
  const apply = $(
    async (c: Parameters<typeof change.submit>[0]): Promise<boolean> =>
      report((await change.submit(c)).value),
  );
  const undo = $(async () => {
    const u = last.value;
    if (!u) return;
    last.value = null;
    const { value } = await undoAction.submit({ undo: u });
    toast.value = value.failed
      ? { tone: "error", message: value.message ?? "元に戻せませんでした" }
      : { tone: "success", message: "元に戻しました。" };
  });

  if (data.value.kind === "missing-binding") {
    return <MissingBindingError backHref="/album/" />;
  }
  if (data.value.kind === "not-found") {
    return (
      <>
        <StatePanel
          tone="empty"
          title="アルバムがありません"
          action={{ href: "/album/", label: "← アルバム" }}
        />
        <Toast toast={toast} onAction$={undo} />
      </>
    );
  }
  const { album, imageBase } = data.value;
  const { shown, notShown } = albumShown(visibility.value, album.photos);
  const hidden = notShown.reduce((n, r) => n + r.count, 0);
  const period = formatPeriod(album.first, album.last);
  const busy = change.isRunning || undoAction.isRunning;

  return (
    <div class="mx-auto max-w-5xl space-y-6">
      <div>
        <nav aria-label="パンくずリスト" class="text-sm">
          <Link prefetch="js" href="/album/" class={backLink}>
            ← アルバム
          </Link>
        </nav>
        <h1 class="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          {album.title}
        </h1>
        <p class={["mt-1 flex flex-wrap gap-x-4 text-sm", muted]}>
          {period && <span>{period}</span>}
          {album.visibility !== "private" && album.shown > 0 && (
            <a
              href={publicAlbumUrl(album.publicId)}
              target="_blank"
              rel="noreferrer"
              class={link}
            >
              公開ページを開く ↗
            </a>
          )}
        </p>
      </div>

      <Form
        action={edit}
        aria-busy={edit.isRunning}
        class={[card, "space-y-4 p-4 sm:p-6"]}
      >
        <AlbumFields album={album} visibility={visibility} />
        <div class="flex justify-end">
          <SubmitButton
            running={edit.isRunning}
            pendingLabel="保存中…"
            class={[buttonPrimary, "max-sm:w-full"]}
          >
            保存
          </SubmitButton>
        </div>
      </Form>

      <section aria-labelledby="album-photos-heading" class="space-y-3">
        <div class="flex flex-wrap items-center gap-3">
          <h2
            id="album-photos-heading"
            class="mr-auto text-lg font-bold tracking-tight"
          >
            写真{" "}
            <span class={["font-normal tabular-nums", muted]}>
              ({album.photos.length})
            </span>
          </h2>
          {album.photos.length > 1 && (
            <label class="flex items-center gap-2 text-sm">
              <span class={["shrink-0", muted]}>並び順</span>
              <select
                disabled={busy}
                onChange$={(_, el) =>
                  apply({ kind: "sort", sort: el.value as "taken" | "manual" })
                }
                class={[field, "w-auto"]}
              >
                <option value="taken" selected={album.sort === "taken"}>
                  撮影日時順
                </option>
                <option value="manual" selected={album.sort === "manual"}>
                  手動
                </option>
              </select>
            </label>
          )}
        </div>
        {visibility.value !== "private" && hidden > 0 && (
          <p
            data-testid="not-shown-notice"
            class="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {shown === 0
              ? "公開サイトに表示できる写真がないので、アルバムも表示されません。"
              : `${album.photos.length} 枚中 ${hidden} 枚は公開サイトに表示されません。`}{" "}
            <span class="tabular-nums">
              (
              {notShown
                .map((r) => `${NOT_SHOWN_LABELS[r.reason]} ${r.count} 枚`)
                .join("、")}
              )
            </span>
          </p>
        )}
        {album.photos.length === 0 ? (
          <StatePanel
            tone="empty"
            level={2}
            title="写真はまだありません"
            action={{ href: "/media/?view=files", label: "写真を選ぶ" }}
          >
            <p>写真を選んで「アルバム…」から追加します。</p>
          </StatePanel>
        ) : (
          <AlbumGrid
            photos={photos.value}
            visibility={visibility.value}
            coverId={coverNow.value}
            picked={picked.value}
            imageBase={imageBase}
            onPick$={(ids) => {
              picked.value = ids;
            }}
            onMove$={(ids, before) => apply({ kind: "move", ids, before })}
          />
        )}
      </section>

      {picked.value.length > 0 && (
        <div
          data-bottom-bar
          role="region"
          aria-label="選んだ写真"
          data-testid="album-bar"
          class={[
            "z-30 flex flex-wrap items-center gap-2 border-zinc-200 bg-white/95 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95",
            "max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:mb-0 max-sm:border-t max-sm:pt-2 max-sm:pr-[max(1rem,env(safe-area-inset-right))] max-sm:pb-[calc(0.5rem+env(safe-area-inset-bottom))] max-sm:pl-[max(1rem,env(safe-area-inset-left))]",
            "sm:sticky sm:bottom-4 sm:rounded-xl sm:border sm:p-2 sm:shadow-lg",
          ]}
        >
          <div class="mr-auto flex items-center gap-2 max-sm:basis-full max-sm:justify-between">
            <p class="text-sm font-semibold tabular-nums">
              {picked.value.length} 件選択
            </p>
            <button
              type="button"
              onClick$={() => (picked.value = [])}
              class={buttonSecondary}
            >
              選択解除
            </button>
          </div>
          {picked.value.length === 1 && (
            <button
              type="button"
              disabled={busy || picked.value[0] === album.coverId}
              onClick$={async () => {
                if (await apply({ kind: "cover", photo: picked.value[0] }))
                  picked.value = [];
              }}
              class={[buttonSecondary, "max-sm:flex-1 max-sm:px-2"]}
            >
              表紙にする
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick$={() => apply({ kind: "remove", ids: picked.value })}
            class={[
              buttonSecondary,
              "text-red-700! max-sm:flex-1 max-sm:px-2 dark:text-red-400!",
            ]}
          >
            アルバムから外す
          </button>
        </div>
      )}

      <div class="flex justify-end border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <button
          type="button"
          disabled={busy}
          onClick$={() => apply({ kind: "delete" })}
          class={[
            buttonSecondary,
            "text-red-700! max-sm:w-full dark:text-red-400!",
          ]}
        >
          アルバムを削除
        </button>
      </div>
      <Toast toast={toast} onAction$={undo} />
    </div>
  );
});

export const head: DocumentHead = ({ resolveValue }) => {
  const d = resolveValue(useAlbum);
  return {
    title: `${d.kind === "ok" ? d.album.title : "アルバム"} — Admin`,
  };
};
