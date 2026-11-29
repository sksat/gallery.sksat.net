import { VISIBILITIES, type Visibility } from "~/lib/types";
import type { MenuItem } from "./context-menu";
import { VISIBILITY_LABELS_JA } from "./visibility-style";

// What can be done to photos in the Files view, defined once for every
// place that offers it: a selection's context menu (file-browser.tsx), a
// tree folder's menu, and the selection bar (selection-bar.tsx: its
// visibility buttons and its 情報… menu). A selected folder stands for
// every photo below it. Pure; photo-actions.spec.ts.

/** A photo action asked of the selection bar, which carries it out. */
export type PhotoCommand =
  | { kind: "visibility"; visibility: Visibility }
  | { kind: "camera" }
  | { kind: "platform" }
  | { kind: "info" }
  | { kind: "tag-fields" }
  | { kind: "metadata" };

/**
 * Where an action is in the bar: a visibility button, or an entry of the
 * 情報… menu. The context menus list them all, in this order.
 */
export type PhotoActionGroup = "visibility" | "info";

export type PhotoAction = {
  /** The menu item's id (photoCommandOf reads it back). */
  id: string;
  label: string;
  group: PhotoActionGroup;
  command: PhotoCommand;
};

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
 * `actions` as menu items (those of `group` only, when given), disabled
 * when there is no photo to act on (`none`).
 */
export const photoMenuItems = (
  actions: readonly PhotoAction[],
  { none = false, group }: { none?: boolean; group?: PhotoActionGroup } = {},
): MenuItem[] =>
  actions
    .filter((a) => group === undefined || a.group === group)
    .map((a) => ({
      kind: "item",
      id: a.id,
      label: a.label,
      ...(a.command.kind === "visibility"
        ? { visibility: a.command.visibility }
        : {}),
      disabled: none,
    }));

/** The command of a picked menu item, or null for another item's id. */
export const photoCommandOf = (
  actions: readonly PhotoAction[],
  id: string,
): PhotoCommand | null => actions.find((a) => a.id === id)?.command ?? null;
