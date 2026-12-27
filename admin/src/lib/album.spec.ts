import { describe, expect, it } from "vitest";
import {
  albumShown,
  dropIndex,
  moveBefore,
  validateAlbumDescription,
  validateAlbumTitle,
} from "./album";

describe("moveBefore", () => {
  it("moves photos before another, in their order", () => {
    const order = [1, 2, 3, 4, 5];
    expect(moveBefore(order, [5], 2)).toEqual([1, 5, 2, 3, 4]);
    expect(moveBefore(order, [1], null)).toEqual([2, 3, 4, 5, 1]);
    expect(moveBefore(order, [4, 1], 3)).toEqual([2, 1, 4, 3, 5]);
  });

  it("stays put when dropped on itself, and gathers there with others", () => {
    expect(moveBefore([1, 2, 3], [2], 2)).toEqual([1, 2, 3]);
    expect(moveBefore([1, 2, 3, 4], [1, 3], 3)).toEqual([2, 1, 3, 4]);
  });

  it("ignores photos that are not in the album", () => {
    expect(moveBefore([1, 2, 3], [9, 3], 1)).toEqual([3, 1, 2]);
    expect(moveBefore([1, 2, 3], [1], 9)).toEqual([2, 3, 1]);
  });
});

describe("dropIndex", () => {
  // Two rows of three 100 × 60 tiles, 10 apart.
  const rects = [0, 1].flatMap((row) =>
    [0, 1, 2].map((col) => ({
      left: col * 110,
      right: col * 110 + 100,
      top: row * 70,
      bottom: row * 70 + 60,
    })),
  );

  it("goes before the tile on its left half, after it on its right", () => {
    expect(dropIndex(rects, 10, 30)).toBe(0);
    expect(dropIndex(rects, 90, 30)).toBe(1);
    expect(dropIndex(rects, 120, 90)).toBe(4);
  });

  it("stays on the pointer's row at its end, and takes the end below all", () => {
    expect(dropIndex(rects, 900, 30)).toBe(3);
    expect(dropIndex(rects, 900, 500)).toBe(6);
    expect(dropIndex([], 0, 0)).toBe(0);
  });
});

describe("albumShown", () => {
  const p = (
    visibility: "private" | "unlisted" | "public",
    ready = true,
    trashed = false,
  ) => ({ visibility, ready, trashed });
  const photos = [
    p("public"),
    p("public"),
    p("unlisted"),
    p("private"),
    p("public", true, true),
    p("unlisted", false),
  ];

  it("counts what is shown, and the rest by why it is not", () => {
    expect(albumShown("public", photos)).toEqual({
      shown: 2,
      notShown: [
        { reason: "private", count: 1 },
        { reason: "unlisted", count: 1 },
        { reason: "trashed", count: 1 },
        { reason: "uploading", count: 1 },
      ],
    });
    expect(albumShown("unlisted", photos)).toMatchObject({ shown: 3 });
    expect(albumShown("private", photos)).toEqual({
      shown: 0,
      notShown: [
        { reason: "private", count: 1 },
        { reason: "trashed", count: 1 },
        { reason: "uploading", count: 1 },
      ],
    });
  });
});

describe("the forms", () => {
  it("trims a title and refuses an empty one", () => {
    expect(validateAlbumTitle("  秋の  旅行 ")).toEqual({
      ok: true,
      value: "秋の 旅行",
    });
    expect(validateAlbumTitle(" ").ok).toBe(false);
    expect(validateAlbumTitle("a".repeat(201)).ok).toBe(false);
  });

  it("keeps a description's lines; an empty one is none", () => {
    expect(validateAlbumDescription("a\r\nb\n")).toEqual({
      ok: true,
      value: "a\nb",
    });
    expect(validateAlbumDescription(" \n")).toEqual({ ok: true, value: null });
  });
});
