import { describe, expect, it } from "vitest";
import {
  onlyVideos,
  photoActions,
  photoCommandOf,
  photoMenuItems,
} from "./photo-actions";

const labels = (fieldTags: string[] | null, anyFields = true) =>
  photoActions({ fieldTags, anyFields }).map((a) => a.label);

describe("photoActions", () => {
  it("lists the visibilities, the turns, then the information, in one order", () => {
    expect(labels([])).toEqual([
      "公開",
      "限定公開",
      "非公開",
      "左に回転",
      "右に回転",
      "アルバムに追加…",
      "カメラ…",
      "プラットフォーム…",
      "タグと撮影データ…",
      "公開する情報…",
    ]);
  });

  it("offers the tag fields of the photos' tags, by name when one", () => {
    expect(labels(["フィルム"])).toContain("フィルムの項目…");
    expect(labels(["フィルム", "レンズ"])).toContain("タグの項目…");
    // Before a folder's photos are known: when the site has any fields.
    expect(labels(null)).toContain("タグの項目…");
    expect(labels(null, false)).not.toContain("タグの項目…");
  });

  it("groups them as the bar shows them", () => {
    const actions = photoActions({ fieldTags: ["フィルム"], anyFields: true });
    expect(
      photoMenuItems(actions, { group: "info" }).map((i) =>
        i.kind === "item" ? i.id : null,
      ),
    ).toEqual(["camera", "platform", "info", "tag-fields", "metadata"]);
    expect(
      photoMenuItems(actions, { group: "visibility" }).map((i) =>
        i.kind === "item" ? i.visibility : null,
      ),
    ).toEqual(["public", "unlisted", "private"]);
  });

  it("disables every item when there is no photo", () => {
    const items = photoMenuItems(
      photoActions({ fieldTags: [], anyFields: false }),
      { none: true },
    );
    expect(
      items.filter((i) => i.kind === "item").every((i) => i.disabled),
    ).toBe(true);
  });

  it("disables only the turns when there are only videos", () => {
    expect(onlyVideos([{ kind: "video" }, { kind: "video" }])).toBe(true);
    expect(onlyVideos([{ kind: "video" }, { kind: "image" }])).toBe(false);
    expect(onlyVideos([])).toBe(false);
    const items = photoMenuItems(
      photoActions({ fieldTags: [], anyFields: false }),
      { videos: true },
    );
    expect(
      items.flatMap((i) => (i.kind === "item" && i.disabled ? [i.label] : [])),
    ).toEqual(["左に回転", "右に回転"]);
  });

  it("reads a picked item back as its command", () => {
    const actions = photoActions({ fieldTags: ["フィルム"], anyFields: true });
    expect(photoCommandOf(actions, "visibility:unlisted")).toEqual({
      kind: "visibility",
      visibility: "unlisted",
    });
    expect(photoCommandOf(actions, "tag-fields")).toEqual({
      kind: "tag-fields",
    });
    expect(photoCommandOf(actions, "rotate:left")).toEqual({
      kind: "rotate",
      by: -90,
    });
    expect(photoCommandOf(actions, "rotate:right")).toEqual({
      kind: "rotate",
      by: 90,
    });
    expect(photoCommandOf(actions, "trash")).toBeNull();
  });

  it("separates the groups in a context menu", () => {
    const items = photoMenuItems(
      photoActions({ fieldTags: [], anyFields: false }),
    );
    expect(items.map((i) => (i.kind === "item" ? i.label : "—"))).toEqual([
      "公開",
      "限定公開",
      "非公開",
      "—",
      "左に回転",
      "右に回転",
      "—",
      "アルバムに追加…",
      "—",
      "カメラ…",
      "プラットフォーム…",
      "タグと撮影データ…",
      "公開する情報…",
    ]);
  });
});
