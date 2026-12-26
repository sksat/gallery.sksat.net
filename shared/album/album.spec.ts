import { describe, expect, it } from "vitest";
import {
  ALBUM_SHOWS,
  albumPeriod,
  albumShowsSql,
  formatPeriod,
  notShownInAlbum,
  sortAlbum,
  type AlbumOrderRow,
} from "./album";

describe("ALBUM_SHOWS", () => {
  it("is the owner's decision: unlisted photos in an unlisted album only", () => {
    expect(ALBUM_SHOWS).toEqual({
      private: [],
      unlisted: ["public", "unlisted"],
      public: ["public"],
    });
    expect(albumShowsSql("a", "m")).toBe(
      "((a.visibility = 'unlisted' AND m.visibility IN ('public', 'unlisted')) OR (a.visibility = 'public' AND m.visibility IN ('public')))",
    );
  });
});

describe("notShownInAlbum", () => {
  const photo = (
    visibility: "private" | "unlisted" | "public",
    over: { ready?: boolean; trashed?: boolean } = {},
  ) => ({ visibility, ready: true, trashed: false, ...over });

  it("names the photo's own reason, else that the album is private", () => {
    expect(notShownInAlbum("public", photo("public"))).toBeNull();
    expect(notShownInAlbum("public", photo("unlisted"))).toBe("unlisted");
    expect(notShownInAlbum("unlisted", photo("unlisted"))).toBeNull();
    expect(notShownInAlbum("unlisted", photo("private"))).toBe("private");
    expect(notShownInAlbum("private", photo("public"))).toBe("album");
    expect(notShownInAlbum("private", photo("private"))).toBe("private");
    for (const album of ["private", "unlisted", "public"] as const) {
      expect(notShownInAlbum(album, photo("public", { trashed: true }))).toBe(
        "trashed",
      );
      expect(notShownInAlbum(album, photo("public", { ready: false }))).toBe(
        "uploading",
      );
    }
  });
});

describe("sortAlbum", () => {
  const row = (
    id: number,
    timestamp: string | null,
    over: Partial<AlbumOrderRow> = {},
  ): AlbumOrderRow => ({
    id,
    timestamp,
    takenLevel: "second",
    position: null,
    ...over,
  });
  const ids = (rows: AlbumOrderRow[]) => rows.map((r) => r.id);

  it("compares instants, whatever their offsets; undated last", () => {
    expect(
      ids(
        sortAlbum(
          [
            row(1, null),
            row(2, "2026-10-01T09:30:00+09:00"),
            row(3, "2026-10-01T08:00:00+08:00"),
          ],
          "taken",
        ),
      ),
    ).toEqual([3, 2, 1]);
  });

  it("orders by what is public of the time, not by the time itself", () => {
    const rows = [
      row(1, "2026-10-05T10:00:00+08:00", { takenLevel: "month" }),
      row(2, "2026-10-02T10:00:00+08:00"),
      row(3, "2026-10-09T10:00:00+08:00", { takenLevel: "hidden" }),
      row(4, "2026-10-01T10:00:00+08:00", { takenLevel: "hidden" }),
      row(5, "2026-10-08T10:00:00+08:00"),
    ];
    // 1 stands at the start of its month; the hidden ones last, by id.
    expect(ids(sortAlbum(rows, "taken"))).toEqual([1, 2, 5, 3, 4]);
  });

  it("follows the owner's positions, new photos after them", () => {
    const rows = [
      row(1, "2026-10-01T00:00:00Z", { position: 2 }),
      row(2, "2026-10-02T00:00:00Z", { position: 0 }),
      row(3, "2026-10-04T00:00:00Z"),
      row(4, "2026-10-03T00:00:00Z"),
      row(5, "2026-10-05T00:00:00Z", { position: 1 }),
    ];
    expect(ids(sortAlbum(rows, "manual"))).toEqual([2, 5, 1, 4, 3]);
    expect(ids(sortAlbum(rows, "taken"))).toEqual([1, 2, 4, 3, 5]);
  });
});

describe("albumPeriod", () => {
  it("is of the public dates only", () => {
    expect(
      albumPeriod([
        { timestamp: "2026-09-30T23:00:00+08:00", takenLevel: "hidden" },
        { timestamp: "2026-10-03T00:30:00+08:00", takenLevel: "second" },
        { timestamp: "2026-10-05T10:00:00+08:00", takenLevel: "date" },
        { timestamp: null, takenLevel: "second" },
      ]),
    ).toEqual({ first: "2026-10-03", last: "2026-10-05" });
    expect(albumPeriod([])).toEqual({ first: null, last: null });
  });
});

describe("formatPeriod", () => {
  it("leaves out what the two dates share", () => {
    expect(formatPeriod("2026-10-01", "2026-10-05")).toBe("2026年10月1日〜5日");
    expect(formatPeriod("2026-09-30", "2026-10-05")).toBe(
      "2026年9月30日〜10月5日",
    );
    expect(formatPeriod("2025-12-31", "2026-01-02")).toBe(
      "2025年12月31日〜2026年1月2日",
    );
    expect(formatPeriod("2026-10-01", "2026-10-01")).toBe("2026年10月1日");
    expect(formatPeriod("2026-10", "2026-11")).toBe("2026年10月〜11月");
    expect(formatPeriod("2025", "2026")).toBe("2025年〜2026年");
    expect(formatPeriod(null, null)).toBeNull();
  });
});
