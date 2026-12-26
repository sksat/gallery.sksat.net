import { describe, expect, it } from "vitest";
import {
  albumIdFromPath,
  albumPhotoDetailUrl,
  albumPhotoUrl,
  albumUrl,
  parseAlbum,
  parseAlbumList,
  replacedTagUrl,
} from "./albums";
import { transformMediaInfo, parseMediaList } from "./types";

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

describe("replacedTagUrl", () => {
  const media = parseMediaList([
    { id: PHOTO, file: null, platform: "Real", tags: ["film"] },
  ]).map(transformMediaInfo);
  const albums = [{ id: ID, replacedTag: "2026-10 旅行" }];
  const to = (path: string) =>
    replacedTagUrl(new URL(path, "https://gallery.sksat.net"), albums, media);
  const tag = encodeURIComponent("2026-10 旅行");

  it("leads a tag's links to the album that took its place", () => {
    expect(to(`/?tag=${tag}`)).toBe(`/album/${ID}/`);
    expect(to(`/?tag=${tag}&tag=film&sort=old`)).toBe(`/album/${ID}/?tag=film`);
    expect(to(`/?camera=gr&tag=${tag}`)).toBe(`/album/${ID}/?camera=gr`);
    expect(to(`/photo/${PHOTO}/?tag=${tag}&tag=film`)).toBe(
      `/photo/${PHOTO}/?album=${ID}&tag=film`,
    );
  });

  it("leaves any other link alone", () => {
    expect(to("/")).toBeNull();
    expect(to("/?tag=film")).toBeNull();
    expect(to("/?tag=unknown")).toBeNull();
    // "Any of these" is no album.
    expect(to(`/?tag=${tag}&tag=film&mode=or`)).toBeNull();
    // The tag is in use again.
    expect(
      replacedTagUrl(
        new URL("https://gallery.sksat.net/?tag=film"),
        [{ id: ID, replacedTag: "film" }],
        media,
      ),
    ).toBeNull();
  });
});
