import { describe, expect, test } from "vitest";

import { sectionOf } from "./section";

describe("sectionOf", () => {
  test.each([
    ["/", "/"],
    ["/?tag=film&camera=pentax-sp", "/"],
    ["/photo/abcdefghjk/detail/", "/"],
    ["/album/", "/album/"],
    ["/album/abcdefghjk/?tag=film", "/album/"],
    ["/photo/abcdefghjk/?album=mnpqrstuvw", "/album/"],
    ["/calendar/2023/12/", "/calendar/"],
    ["/?date=2023-12-04", "/calendar/"],
    ["/?date=nonsense", "/"],
    ["/photo/abcdefghjk/detail/?date=2023", "/calendar/"],
    ["/map/?photo=abcdefghjk", "/map/"],
    ["/camera/virtuallens2/", "/camera/"],
  ])("%s belongs to %s", (path, place) => {
    expect(sectionOf(new URL(path, "https://example.com"))).toBe(place);
  });
});
