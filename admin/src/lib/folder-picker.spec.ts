import { describe, expect, it } from "vitest";

import { folderPickerInitScript } from "./folder-picker";

describe("folderPickerInitScript", () => {
  /** Whether the script marks the page as unable to pick folders. */
  const marked = (
    navigator: { userAgent: string; platform: string; maxTouchPoints: number },
    input: object = { webkitdirectory: false },
  ) => {
    const attrs: Record<string, string> = {};
    new Function("navigator", "document", folderPickerInitScript)(navigator, {
      createElement: () => input,
      documentElement: {
        setAttribute: (k: string, v: string) => (attrs[k] = v),
      },
    });
    return "data-no-folder-picker" in attrs;
  };
  const mac = { userAgent: "Macintosh", platform: "MacIntel" };

  it("leaves browsers that can pick a folder alone", () => {
    expect(marked({ ...mac, maxTouchPoints: 0 })).toBe(false);
    expect(
      marked({
        userAgent: "Android 16; Mobile",
        platform: "Linux armv81",
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });

  it("marks iPhones, and iPads that say they are a Mac", () => {
    expect(
      marked({ userAgent: "iPhone", platform: "iPhone", maxTouchPoints: 5 }),
    ).toBe(true);
    expect(marked({ ...mac, maxTouchPoints: 5 })).toBe(true);
  });

  it("marks browsers without webkitdirectory", () => {
    expect(marked({ ...mac, maxTouchPoints: 0 }, {})).toBe(true);
  });
});
