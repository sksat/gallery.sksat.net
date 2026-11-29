import { describe, expect, it } from "vitest";
import { foldTag, sameTag, suggestTags } from "./tag-suggest";

const names = (r: { name: string }[]) => r.map((t) => t.name);
const tags = (...n: string[]) => n.map((name) => ({ name }));

describe("foldTag", () => {
  it("folds case, width, kana and separators", () => {
    expect(foldTag("VRChat")).toBe("vrchat");
    expect(foldTag("VR Chat")).toBe("vrchat");
    expect(foldTag("ＶＲＣｈａｔ")).toBe("vrchat");
    expect(foldTag("vr-chat")).toBe("vrchat");
    expect(foldTag("vr_chat")).toBe("vrchat");
    expect(foldTag("フィルム")).toBe(foldTag("ふぃるむ"));
    expect(foldTag("ﾌｨﾙﾑ")).toBe(foldTag("フィルム"));
    expect(foldTag("写真・フィルム")).toBe(foldTag("写真フィルム"));
  });

  it("keeps the long vowel mark", () => {
    expect(foldTag("ワールド")).not.toBe(foldTag("ワルド"));
  });

  it("keeps a name of separators only as it is (folded)", () => {
    expect(foldTag("・・")).toBe("・・");
    expect(foldTag("--")).toBe("--");
  });
});

describe("sameTag", () => {
  it("finds the site's spelling of what is typed", () => {
    const site = tags("VRChat", "フィルム");
    expect(sameTag("vrchat", site)?.name).toBe("VRChat");
    expect(sameTag(" VR Chat ", site)?.name).toBe("VRChat");
    expect(sameTag("ふぃるむ", site)?.name).toBe("フィルム");
    expect(sameTag("vrchats", site)).toBeUndefined();
    expect(sameTag("", site)).toBeUndefined();
  });

  it("prefers the one spelled exactly as typed", () => {
    expect(sameTag("vrchat", tags("VRChat", "vrchat"))?.name).toBe("vrchat");
  });
});

describe("suggestTags", () => {
  const site = tags(
    "VRChat",
    "VRChat イベント",
    "cluster",
    "フィルム",
    "フィルムカメラ",
    "モノクロフィルム",
    "draft",
    "夜景",
  );

  it("suggests nothing for nothing typed", () => {
    expect(suggestTags("", site)).toEqual([]);
    expect(suggestTags("  ", site)).toEqual([]);
  });

  it("matches across case, width and spacing", () => {
    for (const q of ["vrchat", "VR Chat", "ＶＲＣｈａｔ", "vr-chat"]) {
      expect(names(suggestTags(q, site))[0]).toBe("VRChat");
    }
  });

  it("matches hiragana to katakana", () => {
    expect(names(suggestTags("ふぃるむ", site))).toEqual([
      "フィルム",
      "フィルムカメラ",
      "モノクロフィルム",
    ]);
  });

  it("ranks the same name, then a prefix, then a substring", () => {
    expect(names(suggestTags("フィルム", site))).toEqual([
      "フィルム",
      "フィルムカメラ",
      "モノクロフィルム",
    ]);
    expect(names(suggestTags("vr", site))).toEqual([
      "VRChat",
      "VRChat イベント",
    ]);
    expect(names(suggestTags("chat", site))).toEqual([
      "VRChat",
      "VRChat イベント",
    ]);
  });

  it("marks how each one matched", () => {
    const r = suggestTags("フィルム", site);
    expect(r.map((t) => t.match)).toEqual(["same", "prefix", "contains"]);
  });

  it("allows small typos, more for longer names", () => {
    expect(names(suggestTags("vrchta", site))[0]).toBe("VRChat");
    expect(names(suggestTags("vrcht", site))[0]).toBe("VRChat");
    expect(names(suggestTags("clustr", site))).toEqual(["cluster"]);
    expect(names(suggestTags("drfat", site))).toEqual(["draft"]);
    // A typo while the name is still being typed.
    expect(names(suggestTags("vrcja", site))).toContain("VRChat");
    expect(suggestTags("clustr", site)[0].match).toBe("typo");
  });

  it("does not guess for short input", () => {
    expect(names(suggestTags("dr", site))).toEqual(["draft"]);
    expect(names(suggestTags("xr", site))).toEqual([]);
    expect(names(suggestTags("夜", site))).toEqual(["夜景"]);
    expect(names(suggestTags("昼景", site))).toEqual([]);
  });

  it("puts the one spelled exactly as typed first", () => {
    const r = suggestTags("VR Chat", [
      { name: "VRChat", count: 9 },
      { name: "VR Chat", count: 1 },
    ]);
    expect(names(r)).toEqual(["VR Chat", "VRChat"]);
  });

  it("puts one found nearer the start first, before the more used", () => {
    const r = suggestTags("chat", [
      { name: "my vrchat", count: 9 },
      { name: "vrchat", count: 1 },
    ]);
    expect(names(r)).toEqual(["vrchat", "my vrchat"]);
  });

  it("puts fewer typos first", () => {
    const r = names(suggestTags("abcdefg", tags("abcxyfg", "abcdefh")));
    expect(r).toEqual(["abcdefh", "abcxyfg"]);
  });

  it("puts the more used first within a rank", () => {
    const r = suggestTags("vr", [
      { name: "VRChat", count: 1 },
      { name: "VRChat イベント", count: 5 },
    ]);
    expect(names(r)).toEqual(["VRChat イベント", "VRChat"]);
  });

  it("leaves out the ones to skip and caps the list", () => {
    expect(
      names(suggestTags("フィルム", site, { skip: ["フィルム"] })),
    ).toEqual(["フィルムカメラ", "モノクロフィルム"]);
    const many = tags(...Array.from({ length: 20 }, (_, i) => `tag${i}`));
    expect(suggestTags("tag", many)).toHaveLength(8);
    expect(suggestTags("tag", many, { limit: 3 })).toHaveLength(3);
  });

  it("keeps the rest of each tag", () => {
    const r = suggestTags("dr", [{ name: "draft", public: false }]);
    expect(r[0]).toMatchObject({ name: "draft", public: false });
  });
});
