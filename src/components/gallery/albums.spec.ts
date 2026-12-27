import { describe, expect, it } from "vitest";
import {
  albumIdFromPath,
  albumPhotoDetailUrl,
  albumPhotoUrl,
  albumUrl,
  goneTag,
  parseAlbum,
  parseAlbumList,
} from "./albums";
import { HIDDEN_ORIGINAL, imageUrl } from "./images";
import { parseMediaList } from "./types";

const ID = "aabbccddee";
const PHOTO = "reaxxxxxxa";

const cover = {
  id: PHOTO,
  file: null,
  width: 60,
  height: 80,
  rotation: 0,
};
const album = {
  id: ID,
  title: "旅行",
  description: null,
  count: 2,
  first: "2026-10-01",
  last: "2026-10-05",
  cover,
  replaced_tag: null,
};

describe("parseAlbum", () => {
  it("reads the list and one album", () => {
    expect(parseAlbumList([album, { id: "x" }, null])).toEqual([
      {
        id: ID,
        title: "旅行",
        description: null,
        count: 2,
        period: "2026年10月1日〜5日",
        cover: { id: PHOTO, file: null, width: 60, height: 80 },
        replacedTag: null,
      },
    ]);
    expect(parseAlbum({ ...album, photos: [], visibility: "public" })).toEqual(
      expect.objectContaining({ unlisted: false, photos: [] }),
    );
  });

  it("keeps that a cover is a video, whose file is no image", () => {
    const [a] = parseAlbumList([
      { ...album, cover: { ...cover, file: "/a.mp4", kind: "video" } },
    ]);
    expect(a.cover.kind).toBe("video");
    expect(imageUrl("https://b2/", a.cover, undefined, "h240")).toBe(
      HIDDEN_ORIGINAL,
    );
  });

  it("takes an album that does not say it is public as unlisted", () => {
    for (const visibility of ["unlisted", undefined, "x"]) {
      expect(parseAlbum({ ...album, photos: [], visibility })?.unlisted).toBe(
        true,
      );
    }
  });
});

describe("URLs within an album", () => {
  const filter = { tags: ["film"], mode: "and" as const };

  it("keep the album and its filters", () => {
    expect(albumUrl(ID)).toBe(`/album/${ID}/`);
    expect(albumUrl(ID, filter, "gr")).toBe(`/album/${ID}/?camera=gr&tag=film`);
    const open = { id: ID, unlisted: false };
    expect(albumPhotoUrl(PHOTO, open, filter)).toBe(
      `/photo/${PHOTO}/?album=${ID}&tag=film`,
    );
    expect(albumPhotoDetailUrl(PHOTO, open)).toBe(
      `/photo/${PHOTO}/detail/?album=${ID}`,
    );
  });

  it("never name an unlisted album in a photo's URL", () => {
    const unlisted = { id: ID, unlisted: true };
    expect(albumPhotoUrl(PHOTO, unlisted, filter, "gr")).toBe(
      `/photo/${PHOTO}/`,
    );
    expect(albumPhotoDetailUrl(PHOTO, unlisted, filter)).toBe(
      `/photo/${PHOTO}/detail/`,
    );
  });

  it("are read back", () => {
    expect(albumIdFromPath(`/album/${ID}/`)).toBe(ID);
    expect(albumIdFromPath("/album/")).toBeNull();
    expect(albumIdFromPath("/album/nope/")).toBeNull();
  });
});

describe("goneTag", () => {
  it("is the one tag of a link that no photo has", () => {
    const media = parseMediaList([
      { id: PHOTO, file: null, platform: "Real", tags: ["film"] },
    ]);
    const gone = (query: string) => goneTag(new URLSearchParams(query), media);
    expect(gone("tag=2026-10 旅行")).toBe("2026-10 旅行");
    expect(gone("")).toBeNull();
    expect(gone("tag=film")).toBeNull();
    expect(gone("tag=Real")).toBeNull();
    // With another tag it is a filter, not a link to the tag.
    expect(gone("tag=2026-10 旅行&tag=film")).toBeNull();
  });
});
