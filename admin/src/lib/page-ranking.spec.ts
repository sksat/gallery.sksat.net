import { describe, expect, it } from "vitest";
import {
  classifyPath,
  lookupsOf,
  pageLabel,
  rankPaths,
  rankingAlbums,
  rankingCameras,
  rankingPhotos,
  resolveRanking,
  splitRanking,
  type RankingPhoto,
} from "./page-ranking";
import { migratedSqlite, sqliteD1 } from "./sqlite-d1";

describe("classifyPath", () => {
  it.each([
    ["/", { kind: "top" }],
    ["/photo/aaaaaaaaa3/", { kind: "photo", publicId: "aaaaaaaaa3" }],
    ["/photo/aaaaaaaaa3", { kind: "photo", publicId: "aaaaaaaaa3" }],
    ["/photo/1", { kind: "old-photo" }],
    ["/photo/30/", { kind: "old-photo" }],
    ["/photo/AAAAAAAAA3/", { kind: "other" }],
    ["/photo/aaaaaaaaa3/x/", { kind: "other" }],
    ["/photo/aaaaaaaaa3/detail/", { kind: "photo", publicId: "aaaaaaaaa3" }],
    ["/photo/aaaaaaaaa3/detail", { kind: "photo", publicId: "aaaaaaaaa3" }],
    ["/photo/aaaaaaaaa3/slideshow/", { kind: "slideshow" }],
    ["/photo/aaaaaaaaa3/slideshow", { kind: "slideshow" }],
    ["/photo/1/slideshow/", { kind: "other" }],
    ["/photo/1/detail/", { kind: "other" }],
    ["/photo/aaaaaaaaa3/detail/x/", { kind: "other" }],
    ["/photo/", { kind: "other" }],
    ["/album/", { kind: "albums" }],
    ["/album/aaaaaaaaa3/", { kind: "album", publicId: "aaaaaaaaa3" }],
    ["/album/aaaaaaaaa3", { kind: "album", publicId: "aaaaaaaaa3" }],
    ["/album/AAAAAAAAA3/", { kind: "other" }],
    ["/album/aaaaaaaaa3/x/", { kind: "other" }],
    ["/camera/", { kind: "cameras" }],
    ["/camera", { kind: "cameras" }],
    ["/camera/pentax-sp/", { kind: "camera", slug: "pentax-sp" }],
    ["/camera/Bad_Slug/", { kind: "other" }],
    ["/calendar/", { kind: "calendar" }],
    ["/calendar/2026/", { kind: "calendar", year: 2026 }],
    ["/calendar/2026/11/", { kind: "calendar", year: 2026, month: 11 }],
    ["/calendar/2026/13/", { kind: "other" }],
    ["/calendar/2026/1/", { kind: "other" }],
    ["/calendar/26/", { kind: "other" }],
    ["/map/", { kind: "map" }],
    ["/map/x/", { kind: "other" }],
    ["/robots.txt", { kind: "other" }],
  ])("%s", (path, kind) => expect(classifyPath(path)).toEqual(kind));
});

describe("pageLabel", () => {
  const cameras = new Map([["pentax-sp", "PENTAX SP"]]);
  it.each([
    ["/", "トップ"],
    ["/album/", "アルバム"],
    ["/album/aaaaaaaaa3/", null],
    ["/camera/", "カメラ"],
    ["/camera/pentax-sp/", "PENTAX SP"],
    ["/camera/gone/", null],
    ["/calendar/", "カレンダー"],
    ["/calendar/2026/", "2026年"],
    ["/calendar/2026/01/", "2026年1月"],
    ["/map/", "地図"],
    ["/photo/aaaaaaaaa3/", null],
    ["/x", null],
  ])("%s", (path, label) =>
    expect(pageLabel(classifyPath(path), cameras)).toBe(label),
  );
});

const page = (path: string, pageViews: number, visits = pageViews) => ({
  path,
  pageViews,
  visits,
});

describe("rankPaths", () => {
  it("adds up the forms of a page and ranks by page views", () => {
    const ranked = rankPaths(
      [
        page("/", 45),
        page("/photo/aaaaaaaaa3", 4, 2),
        page("/photo/aaaaaaaaa3/", 4, 3),
        // The photo's detail page counts for the photo.
        page("/photo/aaaaaaaaa3/detail/", 3, 2),
        page("/photo/aaaaaaaaa3/detail", 1, 1),
        page("/camera/pentax-sp/", 7),
        page("/camera/pentax-sp", 1),
        page("/map/", 8),
      ],
      10,
    );
    expect(ranked.map((r) => [r.path, r.pageViews, r.visits])).toEqual([
      ["/", 45, 45],
      ["/photo/aaaaaaaaa3/", 12, 8],
      ["/camera/pentax-sp/", 8, 8],
      ["/map/", 8, 8],
    ]);
  });

  it("puts all old numeric URLs into one entry after the top pages", () => {
    const ranked = rankPaths(
      [
        page("/", 45),
        page("/photo/1", 5),
        page("/photo/0", 3),
        page("/photo/30/", 3),
        page("/map/", 2),
        page("/camera/", 1),
      ],
      2,
    );
    expect(ranked.map((r) => [r.page.kind, r.pageViews])).toEqual([
      ["top", 45],
      ["map", 2],
      ["old-photo", 11],
    ]);
  });

  it("adds the slideshows up into one page, not to their photos", () => {
    const s = splitRanking(
      [
        page("/photo/aaaaaaaaa3/", 4),
        page("/photo/aaaaaaaaa3/slideshow/", 9),
        page("/photo/aaaaaaaaa2/slideshow", 6),
        page("/map/", 8),
      ],
      { photos: 5, pages: 5 },
    );
    expect(s.photos.map((r) => [r.path, r.pageViews])).toEqual([
      ["/photo/aaaaaaaaa3/", 4],
    ]);
    expect(s.others.map((r) => [r.page.kind, r.pageViews])).toEqual([
      ["slideshow", 15],
      ["map", 8],
    ]);
    expect(resolveRanking(s.others, [], [], [])[0]).toEqual({
      kind: "slideshow",
      pageViews: 15,
      visits: 15,
    });
  });

  it("splits the photos from the other pages, each its own top", () => {
    const pages = [
      page("/", 45),
      page("/photo/aaaaaaaaa3/", 12),
      page("/photo/aaaaaaaaa2/detail/", 9),
      page("/photo/aaaaaaaaa4/", 2),
      page("/map/", 8),
      page("/camera/", 3),
      page("/photo/1", 5),
    ];
    const s = splitRanking(pages, { photos: 2, pages: 2 });
    expect(s.photos.map((r) => [r.path, r.pageViews])).toEqual([
      ["/photo/aaaaaaaaa3/", 12],
      ["/photo/aaaaaaaaa2/", 9],
    ]);
    expect(s.others.map((r) => [r.page.kind, r.pageViews])).toEqual([
      ["top", 45],
      ["map", 8],
      ["old-photo", 5],
    ]);
    // No pages asked for: not even the old URLs.
    expect(splitRanking(pages, { photos: 1, pages: 0 }).others).toEqual([]);
  });

  it("collects the photos, albums and cameras to look up", () => {
    const ranked = rankPaths(
      [
        page("/photo/aaaaaaaaa3/", 3),
        page("/photo/aaaaaaaaa3", 1),
        page("/album/aaaaaaaaa3/", 2),
        page("/camera/pentax-sp/", 2),
        page("/photo/1", 1),
      ],
      10,
    );
    expect(lookupsOf(ranked)).toEqual({
      publicIds: ["aaaaaaaaa3"],
      albumIds: ["aaaaaaaaa3"],
      slugs: ["pentax-sp"],
    });
  });
});

describe("resolveRanking", () => {
  const photo: RankingPhoto = {
    id: 2,
    public_id: "aaaaaaaaa3",
    file: "/mock/vrchat1.png",
    path: "/VRChat/vrchat1.png",
    platform: "VRChat",
    visibility: "public",
  };
  it("names each row and links it", () => {
    const ranked = rankPaths(
      [
        page("/", 10),
        page("/photo/aaaaaaaaa3/", 9),
        page("/photo/zzzzzzzzzz/", 8),
        page("/camera/pentax-sp/", 7),
        page("/camera/unknown/", 6),
        page("/photo/1", 1),
      ],
      10,
    );
    expect(
      resolveRanking(
        ranked,
        [photo],
        [{ slug: "pentax-sp", name: "PENTAX SP" }],
        [],
      ),
    ).toEqual([
      {
        kind: "page",
        page: "top",
        label: "トップ",
        href: "https://gallery.sksat.net/",
        pageViews: 10,
        visits: 10,
      },
      {
        kind: "photo",
        photo,
        href: "https://gallery.sksat.net/photo/aaaaaaaaa3/",
        pageViews: 9,
        visits: 9,
      },
      {
        kind: "gone",
        label: "/photo/zzzzzzzzzz/",
        pageViews: 8,
        visits: 8,
      },
      {
        kind: "page",
        page: "camera",
        label: "PENTAX SP",
        href: "https://gallery.sksat.net/camera/pentax-sp/",
        pageViews: 7,
        visits: 7,
      },
      {
        kind: "page",
        page: "camera",
        label: "/camera/unknown/",
        href: "https://gallery.sksat.net/camera/unknown/",
        pageViews: 6,
        visits: 6,
      },
      { kind: "old", pageViews: 1, visits: 1 },
    ]);
  });
});

describe("resolveRanking of albums", () => {
  const counts = { pageViews: 2, visits: 2 };
  const url = (id: string) => `https://gallery.sksat.net/album/${id}/`;
  const ranked = rankPaths(
    ["aaaaaaaaa3", "aaaaaaaaa4", "aaaaaaaaa5", "aaaaaaaaa6"].map((id) =>
      page(`/album/${id}/`, 2),
    ),
    10,
  );
  it("links those that open, by title", () => {
    expect(
      resolveRanking(
        ranked,
        [],
        [],
        [
          { public_id: "aaaaaaaaa3", title: "旅行", visibility: "public" },
          { public_id: "aaaaaaaaa4", title: "限定", visibility: "unlisted" },
          { public_id: "aaaaaaaaa5", title: "準備中", visibility: "private" },
        ],
      ),
    ).toEqual([
      {
        kind: "page",
        page: "album",
        label: "旅行",
        href: url("aaaaaaaaa3"),
        ...counts,
      },
      {
        kind: "page",
        page: "album",
        label: "限定",
        href: url("aaaaaaaaa4"),
        ...counts,
      },
      { kind: "gone", label: "準備中", ...counts },
      { kind: "gone", label: "/album/aaaaaaaaa6/", ...counts },
    ]);
  });
  it("keeps the links by their path without the lookup", () => {
    expect(resolveRanking(ranked.slice(0, 1), [], [], null)).toEqual([
      {
        kind: "page",
        page: "album",
        label: "/album/aaaaaaaaa3/",
        href: url("aaaaaaaaa3"),
        ...counts,
      },
    ]);
  });
});

describe("resolveRanking without the photo lookup", () => {
  it("keeps photo pages as links by their path", () => {
    const ranked = rankPaths([page("/photo/aaaaaaaaa3", 2)], 10);
    expect(resolveRanking(ranked, null, [], null)).toEqual([
      {
        kind: "page",
        page: "photo",
        label: "/photo/aaaaaaaaa3/",
        href: "https://gallery.sksat.net/photo/aaaaaaaaa3/",
        pageViews: 2,
        visits: 2,
      },
    ]);
  });
});

describe("lookups on the real schema", () => {
  it("finds listed photos only, cameras by slug and albums by id", async () => {
    const db = migratedSqlite();
    db.exec(`INSERT INTO media (file, platform, public_id) VALUES
        ('/a.png', 'Real', 'aaaaaaaaa2'),
        ('/b.png', 'Real', 'aaaaaaaaa3');
      INSERT INTO media (file, platform, public_id, status) VALUES
        ('/c.png', 'Real', 'aaaaaaaaa4', 'uploading');
      INSERT INTO media (file, platform, public_id, trashed_at) VALUES
        ('/d.png', 'Real', 'aaaaaaaaa5', '2026-01-01T00:00:00Z');
      INSERT INTO camera (slug, name) VALUES ('pentax-sp', 'PENTAX SP');
      INSERT INTO album (public_id, title) VALUES ('aaaaaaaaa6', '旅行');`);
    const d1 = sqliteD1(db);
    const found = await rankingPhotos(d1, [
      "aaaaaaaaa3",
      "aaaaaaaaa4",
      "aaaaaaaaa5",
    ]);
    expect(found).toEqual([
      {
        id: 2,
        public_id: "aaaaaaaaa3",
        file: "/b.png",
        path: "/b.png",
        platform: "Real",
        visibility: "private",
      },
    ]);
    expect(await rankingCameras(d1, ["pentax-sp", "x"])).toEqual([
      { slug: "pentax-sp", name: "PENTAX SP" },
    ]);
    expect(await rankingAlbums(d1, ["aaaaaaaaa6", "aaaaaaaaa7"])).toEqual([
      { public_id: "aaaaaaaaa6", title: "旅行", visibility: "private" },
    ]);
    expect(await rankingPhotos(d1, [])).toEqual([]);
    expect(await rankingAlbums(d1, [])).toEqual([]);
    expect(await rankingCameras(d1, [])).toEqual([]);
  });
});
