import { VISIBILITIES, type Visibility } from "~/lib/types";
import type { MenuItem } from "./context-menu";
import { VISIBILITY_LABELS_JA } from "./visibility-style";

// What can be done to photos in the Files view, defined once for every
// place that offers it: a selection's context menu (file-browser.tsx), a
// tree folder's menu, and the selection bar (selection-bar.tsx: its
// visibility buttons, its turn buttons and its 情報… menu). A selected folder stands for
// every photo below it. Pure; photo-actions.spec.ts.

/** A photo action asked of the selection bar, which carries it out. */
export type PhotoCommand =
  | { kind: "visibility"; visibility: Visibility }
  | { kind: "camera" }
  | { kind: "platform" }
  | { kind: "info" }
  | { kind: "tag-fields" }
  | { kind: "metadata" }
  /** Pick an album (or name a new one) to put the photos in. */
  | { kind: "album" }
  /** Turn how each photo is shown (0022), from its own rotation. */
  | { kind: "rotate"; by: -90 | 90 };

/**
 * Where an action is in the bar: a visibility button, a turn button, the
 * アルバム button, or an entry of the 情報… menu. The context menus list
 * them all, in this order, a separator between groups.
 */
export type PhotoActionGroup = "visibility" | "rotate" | "album" | "info";

export type PhotoAction = {
  /** The menu item's id (photoCommandOf reads it back). */
  id: string;
  label: string;
  group: PhotoActionGroup;
  command: PhotoCommand;
};

/** 左に回転 / 右に回転: also the edit page's (rotate-buttons.tsx). */
export const ROTATE_ACTIONS = [
  {
    id: "rotate:left",
    label: "左に回転",
    group: "rotate",
    command: { kind: "rotate", by: -90 },
  },
  {
    id: "rotate:right",
    label: "右に回転",
    group: "rotate",
    command: { kind: "rotate", by: 90 },
  },
] as const satisfies readonly PhotoAction[];

/**
 * The photo actions for photos whose tags with fields (bulk-tag-field.ts
 * tagsWithFields) are `fieldTags`: タグの項目… only when there are some,
 * named after the tag when it is one. `fieldTags` null: not known yet (a
 * folder's photos are counted once it is picked); then タグの項目… is
 * offered when the site has any tag fields (`anyFields`), and the bar
 * opens it once it knows the photos have some.
 */
export const photoActions = ({
  fieldTags,
  anyFields,
}: {
  fieldTags: readonly string[] | null;
  anyFields: boolean;
}): PhotoAction[] => {
  const tagFields: PhotoAction[] =
    fieldTags === null
      ? anyFields
        ? [tagFieldsAction("タグの項目…")]
        : []
      : fieldTags.length === 0
        ? []
        : [
            tagFieldsAction(
              fieldTags.length === 1 ? `${fieldTags[0]}の項目…` : "タグの項目…",
            ),
          ];
  return [
    ...[...VISIBILITIES].reverse().map((v): PhotoAction => ({
      id: `visibility:${v}`,
      label: VISIBILITY_LABELS_JA[v],
      group: "visibility",
      command: { kind: "visibility", visibility: v },
    })),
    ...ROTATE_ACTIONS,
    {
      id: "album",
      label: "アルバムに追加…",
      group: "album",
      command: { kind: "album" },
    },
    simple("camera", "カメラ…"),
    simple("platform", "プラットフォーム…"),
    simple("info", "タグと撮影データ…"),
    ...tagFields,
    simple("metadata", "公開する情報…"),
  ];
};

const simple = (
  kind: "camera" | "platform" | "info" | "metadata",
  label: string,
): PhotoAction => ({ id: kind, label, group: "info", command: { kind } });

const tagFieldsAction = (label: string): PhotoAction => ({
  id: "tag-fields",
  label,
  group: "info",
  command: { kind: "tag-fields" },
});

/**
 * Whether `photos` are all videos (0025), which are not turned (one that is
 * among photos is left as it is).
 */
export const onlyVideos = (
  photos: readonly { kind?: string | null }[],
): boolean => photos.length > 0 && photos.every((p) => p.kind === "video");

/**
 * `actions` as menu items (those of `group` only, when given; else all,
 * a separator between groups), disabled when there is no photo to act on
 * (`none`); the turns also when there are only videos (`videos`).
 */
export const photoMenuItems = (
  actions: readonly PhotoAction[],
  {
    none = false,
    videos = false,
    group,
  }: { none?: boolean; videos?: boolean; group?: PhotoActionGroup } = {},
): MenuItem[] => {
  const out: MenuItem[] = [];
  let last: PhotoActionGroup | null = null;
  for (const a of actions) {
    if (group !== undefined && a.group !== group) continue;
    if (last !== null && a.group !== last) {
      out.push({ kind: "separator", id: `photo-${a.group}` });
    }
    last = a.group;
    out.push({
      kind: "item",
      id: a.id,
      label: a.label,
      ...(a.command.kind === "visibility"
        ? { visibility: a.command.visibility }
        : {}),
      disabled: none || (videos && a.group === "rotate"),
    });
  }
  return out;
};

/** The command of a picked menu item, or null for another item's id. */
export const photoCommandOf = (
  actions: readonly PhotoAction[],
  id: string,
): PhotoCommand | null => actions.find((a) => a.id === id)?.command ?? null;
