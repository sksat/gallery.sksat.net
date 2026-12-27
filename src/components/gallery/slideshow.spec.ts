import { describe, expect, it } from "vitest";

import { captionOf, drawnWidth, fillsScreen } from "./slideshow";
import { transformMediaInfo, type MediaInfoJSON } from "./types";

const HD = { width: 1920, height: 1080 };
const PHONE = { width: 390, height: 844 };

describe("fillsScreen", () => {
  it("fills a screen of about the photo's shape", () => {
    expect(fillsScreen({ width: 7680, height: 4320 }, HD)).toBe(true);
    expect(
      fillsScreen({ width: 7680, height: 4320 }, { width: 1920, height: 1200 }),
    ).toBe(true);
  });
  it("shows the photo whole when much would be cut off", () => {
    expect(fillsScreen({ width: 6000, height: 4000 }, HD)).toBe(false);
    expect(fillsScreen({ width: 4320, height: 7680 }, HD)).toBe(false);
    expect(fillsScreen({ width: 7680, height: 4320 }, PHONE)).toBe(false);
  });
});

describe("drawnWidth", () => {
  it("is the screen's width when the photo fills it or is wider", () => {
    expect(drawnWidth({ width: 7680, height: 4320 }, HD)).toBe(1920);
    expect(drawnWidth({ width: 7680, height: 4320 }, PHONE)).toBe(390);
  });
  it("is what the screen's height leaves a portrait photo", () => {
    expect(drawnWidth({ width: 4000, height: 6000 }, HD)).toBe(720);
  });
  it("is the screen's width when the size is not known", () => {
    expect(drawnWidth({}, HD)).toBe(1920);
  });
});

describe("captionOf", () => {
  const photo = (over: Partial<MediaInfoJSON>) =>
    transformMediaInfo({
      id: "vrcxxxxxxa",
      file: null,
      platform: "VRChat",
      timestamp: null,
      camera: null,
      tags: [],
      ...over,
    });
  const camera = {
    slug: "x",
    name: "X100",
    manufacturer: null,
    model: null,
  };

  it("is the date and the world, or else the camera", () => {
    const when = {
      timestamp: "2023-12-02T09:00:00+09:00",
      timestamp_precision: "date" as const,
    };
    expect(
      captionOf(photo({ ...when, camera, world: { id: null, name: "Home" } })),
    ).toEqual(["2023/12/02", "Home"]);
    expect(captionOf(photo({ ...when, camera }))).toEqual([
      "2023/12/02",
      "X100",
    ]);
  });
  it("has nothing the API did not give", () => {
    expect(captionOf(photo({}))).toEqual([]);
  });
});
