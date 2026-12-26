import {
  component$,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@builder.io/qwik";
import { loadTagAlbumPlan } from "~/lib/album-server";
import type { TagAlbumPlan } from "~/lib/db-album";
import {
  buttonPrimary,
  buttonSecondary,
  card,
  muted,
  VISIBILITY_LABELS,
} from "./ui";

// タグをアルバムにする: says what will happen to this tag's photos (it
// differs by tag: db-album.ts albumFromTag) before it does. Undone from
// the page's toast. A sheet along the bottom on phones.

type Props = {
  tag: string;
  /** Makes it; true when it went through. */
  onMake$: QRL<() => Promise<boolean>>;
  onClose$: QRL<() => void>;
};

/** What will happen, a line each. */
const effects = (p: TagAlbumPlan): string[] => [
  `『${p.tag}』の写真 ${p.count} 枚で、同じ名前のアルバムを作ります。アルバムは${VISIBILITY_LABELS[p.visibility]}です。`,
  ...(p.kept === null
    ? [
        "写真からこのタグを外します。",
        ...(p.visibility === "public"
          ? ["公開サイトのこのタグへのリンクは、アルバムを開くようになります。"]
          : []),
      ]
    : p.kept === "fields"
      ? ["このタグには項目があるので、タグは写真に残します。"]
      : ["このタグはカメラにも付いているので、タグは残します。"]),
  ...(p.hidden > 0
    ? [
        `このタグを非表示にしている写真 ${p.hidden} 枚は、アルバムに入れません。タグもそのまま残します。`,
      ]
    : []),
  ...(p.rules > 0
    ? [
        "このタグを付ける「アップロード時のルール」はそのまま残ります。これからアップロードする写真は、アルバムには入りません。",
      ]
    : []),
];

export const TagAlbumDialog = component$<Props>(
  ({ tag, onMake$, onClose$ }) => {
    const ref = useSignal<HTMLDialogElement>();
    const plan = useSignal<TagAlbumPlan | null>(null);
    const failed = useSignal(false);
    const busy = useSignal(false);
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(async () => {
      ref.value?.showModal();
      try {
        plan.value = await loadTagAlbumPlan(tag);
      } catch {
        failed.value = true;
      }
    });
    const p = plan.value;
    const none = p !== null && p.count === 0;
    return (
      <dialog
        ref={ref}
        aria-labelledby="tag-album-title"
        onClose$={onClose$}
        onClick$={(ev, el) => {
          if (ev.target === el) el.close();
        }}
        class={[
          "m-auto w-[min(32rem,calc(100vw-2rem))] max-w-none bg-transparent p-0 text-inherit backdrop:bg-black/40",
          "max-sm:fixed max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:m-0 max-sm:max-h-[85dvh] max-sm:w-full max-sm:overflow-y-auto",
        ]}
      >
        <div
          data-testid="tag-album"
          aria-busy={p === null && !failed.value}
          class={[
            card,
            "space-y-4 p-4 max-sm:rounded-b-none max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]",
          ]}
        >
          <h2
            id="tag-album-title"
            tabIndex={-1}
            autofocus
            class="text-base font-semibold outline-none"
          >
            『{tag}』をアルバムにする
          </h2>
          {failed.value ? (
            <p role="alert" class="text-sm text-red-700 dark:text-red-400">
              読み込めませんでした。閉じてもう一度開いてください。
            </p>
          ) : p === null ? (
            <p class={["text-sm", muted]}>読み込み中…</p>
          ) : none ? (
            <p class="text-sm">アルバムに入れられる写真がありません。</p>
          ) : (
            <ul class="list-disc space-y-1.5 pl-5 text-sm">
              {effects(p).map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          <div class="flex justify-end gap-2">
            <button
              type="button"
              onClick$={() => ref.value?.close()}
              class={[buttonSecondary, "max-sm:flex-1"]}
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={busy.value || p === null || none}
              onClick$={async () => {
                busy.value = true;
                try {
                  if (await onMake$()) ref.value?.close();
                } finally {
                  busy.value = false;
                }
              }}
              class={[buttonPrimary, "max-sm:flex-1"]}
            >
              アルバムにする
            </button>
          </div>
        </div>
      </dialog>
    );
  },
);
