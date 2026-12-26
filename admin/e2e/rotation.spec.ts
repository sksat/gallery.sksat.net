import { expect, test, type Page } from "@playwright/test";
import { dropZoneOf, folderWith, newFolder, tick, tile } from "./files-helpers";

// Turning how a photo is shown (migration 0022): 左に回転 / 右に回転 on its
// edit page and for the Files view's selection (photos and folders), with
// 元に戻す. The original never changes; its resized copies are made again,
// turned (here by the browser maker, the fixture's setting; /thumb serves
// them from the local bucket).

/** A real `w` x `h` PNG drawn by the browser. */
const drawnPng = async (page: Page, w: number, h: number) => {
  const base64 = await page.evaluate(
    async ([w, h]) => {
      const c = new OffscreenCanvas(w, h);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#1d4ed8";
      ctx.fillRect(0, 0, w, h);
      // A mark in the top-left corner, to tell the way up.
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(0, 0, w / 4, h / 4);
      const blob = await c.convertToBlob({ type: "image/png" });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (const b of bytes) s += String.fromCharCode(b);
      return btoa(s);
    },
    [w, h],
  );
  return Buffer.from(base64, "base64");
};

/** The size of the thumbnail /thumb serves (not from the browser cache). */
const thumbSize = (page: Page, url: string) =>
  page.evaluate(async (url) => {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const image = await createImageBitmap(await res.blob());
    return `${image.width}x${image.height}`;
  }, url);

test("a photo is turned on its edit page, its copies made turned, and back", async ({
  page,
}) => {
  await page.goto("/media/?view=files&dir=/mock");
  await newFolder(page, "/mock", "turn");
  await dropZoneOf(page, "/mock/turn");
  await page.getByTestId("upload-input").setInputFiles([
    {
      name: "wide.png",
      mimeType: "image/png",
      buffer: await drawnPng(page, 2000, 1000),
    },
  ]);
  await expect(
    page.getByTestId("upload-panel").getByRole("heading"),
  ).toHaveText("1 件アップロードしました");
  const file = "/mock/turn/wide.png";
  await expect
    .poll(() => thumbSize(page, `/thumb/h240${file}`), { timeout: 15_000 })
    .toBe("480x240");

  await page.getByRole("button", { name: "閉じる" }).click();
  await tile(page, "wide.png").dblclick();
  await expect(page).toHaveURL(/\/media\/\d+\//);
  const turns = page.getByRole("group", { name: "写真の向き" });
  await turns.getByRole("button", { name: "右に回転" }).click();
  await expect(page.getByText("右に回転しました。")).toBeVisible();
  // Made again by the browser maker, a quarter turned: 1000 x 2000.
  await expect
    .poll(() => thumbSize(page, `/thumb/h240${file}?r=90`), {
      timeout: 15_000,
    })
    .toBe("120x240");

  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByText("元に戻しました。")).toBeVisible();
  await expect
    .poll(() => thumbSize(page, `/thumb/h240${file}`), { timeout: 15_000 })
    .toBe("480x240");

  // Twice to the left: upside down, the size as it was.
  await turns.getByRole("button", { name: "左に回転" }).click();
  await expect(page.getByText("左に回転しました。")).toBeVisible();
  await turns.getByRole("button", { name: "左に回転" }).click();
  await expect(page.getByText("左に回転しました。")).toBeVisible();
  await expect
    .poll(() => thumbSize(page, `/thumb/h240${file}?r=180`), {
      timeout: 15_000,
    })
    .toBe("480x240");

  // While enlarged: R / Shift+R and the viewer's buttons, the toast (and
  // its 元に戻す) over the viewer, which stays open.
  await page.getByRole("button", { name: "写真を全画面で表示" }).click();
  const viewer = page.getByTestId("fullscreen");
  await expect(viewer).toBeVisible();
  const inViewer = viewer.getByRole("group", { name: "写真の向き" });
  await expect(
    inViewer.getByRole("button", { name: "右に回転" }),
  ).toHaveAttribute("aria-keyshortcuts", "R");
  await page.keyboard.press("r");
  await expect(viewer.getByText("右に回転しました。")).toBeVisible();
  await viewer.getByRole("button", { name: "元に戻す" }).click();
  await expect(viewer.getByText("元に戻しました。")).toBeVisible();
  await page.keyboard.press("Shift+R");
  await expect(viewer.getByText("左に回転しました。")).toBeVisible();
  await inViewer.getByRole("button", { name: "右に回転" }).click();
  await expect(viewer.getByText("右に回転しました。")).toBeVisible();
  await expect(viewer).toBeVisible();
  // 180 → 270 → (undo) 180 → 90 → 180.
  await expect
    .poll(() => thumbSize(page, `/thumb/h240${file}?r=180`), {
      timeout: 15_000,
    })
    .toBe("480x240");
});

test("the selection's photos and a folder's are turned, with 元に戻す", async ({
  page,
}) => {
  await folderWith(page, "turns", ["a.png", "b.png"]);
  await tick(page, "a.png").click();
  await tick(page, "b.png").click();
  const bar = page.getByTestId("selection-bar");
  await bar.getByRole("button", { name: "右に回転" }).click();
  await expect(page.getByText("2 枚を右に回転しました。")).toBeVisible();
  // The selection stays: it can be turned again.
  await expect(bar.getByTestId("selection-summary")).toContainText("2");
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByText("元に戻しました。")).toBeVisible();

  // The context menu has the same.
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await tile(page, "a.png").click({ button: "right" });
  await page.getByRole("menuitem", { name: "左に回転" }).click();
  await expect(page.getByText("1 枚を左に回転しました。")).toBeVisible();

  // A folder: every photo below it.
  await page.goto("/media/?view=files&dir=/mock");
  await tile(page, "turns").click({ button: "right" });
  await page.getByRole("menuitem", { name: "右に回転" }).click();
  await expect(page.getByText("2 枚を右に回転しました。")).toBeVisible();
});

// Each image of a photo has its own rotation (0023): a retouched one
// follows the original's until it is turned itself. What /thumb serves
// for the photo is the shown image, at its rotation: the original here is
// 2:1 (480x240 upright, 120x240 turned), the retouch 3:1 (720x240, 80x240).

/** A new folder under /mock with drawn photos, uploaded. */
const drawnFolder = async (
  page: Page,
  name: string,
  files: [name: string, w: number, h: number][],
) => {
  await page.goto("/media/?view=files&dir=/mock");
  await newFolder(page, "/mock", name);
  await dropZoneOf(page, `/mock/${name}`);
  const inputs = [];
  for (const [f, w, h] of files) {
    inputs.push({
      name: f,
      mimeType: "image/png",
      buffer: await drawnPng(page, w, h),
    });
  }
  await page.getByTestId("upload-input").setInputFiles(inputs);
  await expect(
    page.getByTestId("upload-panel").getByRole("heading"),
  ).toHaveText(`${files.length} 件アップロードしました`);
  await page.getByRole("button", { name: "閉じる" }).click();
  await page.waitForLoadState("networkidle");
};

const openPhoto = async (page: Page, dir: string, name: string) => {
  await page.goto(`/media/?view=files&dir=${dir}`, {
    waitUntil: "networkidle",
  });
  await tile(page, name).dblclick();
  await expect(page).toHaveURL(/\/media\/\d+\//);
  await expect(page.getByTestId("photo-files")).toBeVisible();
  await expect(page.getByTestId("drop-zone")).toHaveAttribute(
    "data-ready",
    "",
  );
};

/** What /thumb serves for the photo whose original is `file`, once made. */
const shownAs = (page: Page, file: string, size: string) =>
  expect
    .poll(() => thumbSize(page, `/thumb/h240${file}`), { timeout: 15_000 })
    .toBe(size);

test("a retouched image is turned on its own, and switching turns nothing", async ({
  page,
}) => {
  // (Sizes of their own: the same bytes as another photo's are refused.)
  await drawnFolder(page, "turn-rt", [["p.png", 1800, 900]]);
  const file = "/mock/turn-rt/p.png";
  await openPhoto(page, "/mock/turn-rt", "p.png");
  const toast = page.getByTestId("toast");
  const turns = page.getByRole("group", { name: "写真の向き" });
  await turns.getByRole("button", { name: "右に回転" }).click();
  await expect(page.getByText("右に回転しました。")).toBeVisible();
  await shownAs(page, file, "120x240");

  // Added, not shown; then shown, turned as the original is.
  await page.getByTestId("edit-upload-input").setInputFiles([
    {
      name: "p-Edit.png",
      mimeType: "image/png",
      buffer: await drawnPng(page, 2700, 900),
    },
  ]);
  await expect(page.getByTestId("upload-row")).toHaveAttribute(
    "data-status",
    "done",
  );
  const files = page.getByTestId("photo-file");
  await expect(files).toHaveCount(2);
  await expect(files.first()).toHaveAttribute("data-shown", "");
  await page
    .getByRole("radio", { name: "p-Edit.png を公開サイトに表示" })
    .check();
  await expect(toast).toContainText("公開サイトに表示する画像を変えました。");
  await shownAs(page, file, "80x240");

  // Its first turn undone: it follows the original again.
  await turns.getByRole("button", { name: "左に回転" }).click();
  await expect(toast).toContainText("左に回転しました。");
  await shownAs(page, file, "720x240");
  await toast.getByRole("button", { name: "元に戻す" }).click();
  await expect(toast).toContainText("元に戻しました。");
  await shownAs(page, file, "80x240");

  // Turned on its own; the original keeps its rotation.
  await turns.getByRole("button", { name: "左に回転" }).click();
  await expect(toast).toContainText("左に回転しました。");
  await shownAs(page, file, "720x240");
  await page.getByRole("radio", { name: "p.png を公開サイトに表示" }).check();
  await expect(toast).toContainText("公開サイトに表示する画像を変えました。");
  await shownAs(page, file, "120x240");
  // Back to the retouch: as it was turned, nothing turned again.
  await page
    .getByRole("radio", { name: "p-Edit.png を公開サイトに表示" })
    .check();
  await expect(toast).toContainText("公開サイトに表示する画像を変えました。");
  await shownAs(page, file, "720x240");
  // The switch undone: the original, at its own rotation.
  await toast.getByRole("button", { name: "元に戻す" }).click();
  await expect(toast).toContainText("元に戻しました。");
  await expect(files.first()).toHaveAttribute("data-shown", "");
  await shownAs(page, file, "120x240");
});

test("a photo merged in keeps the rotation it was seen at, and both come back on undo", async ({
  page,
}) => {
  await drawnFolder(page, "turn-merge", [
    ["m.png", 2200, 1100],
    ["m-Edit.png", 3300, 1100],
  ]);
  const original = "/mock/turn-merge/m.png";
  const retouch = "/mock/turn-merge/m-Edit.png";
  await openPhoto(page, "/mock/turn-merge", "m.png");
  await page
    .getByRole("group", { name: "写真の向き" })
    .getByRole("button", { name: "右に回転" })
    .click();
  await expect(page.getByText("右に回転しました。")).toBeVisible();
  await shownAs(page, original, "120x240");
  await shownAs(page, retouch, "720x240");

  const merge = async () => {
    await page.goto("/media/retouch/");
    await page
      .getByTestId("merge-candidate")
      .filter({ hasText: "m-Edit.png" })
      .getByRole("checkbox", { name: "m-Edit.png を m.png に統合する" })
      .check();
    await page.getByRole("button", { name: "統合", exact: true }).click();
    await expect(page.getByTestId("toast")).toContainText(
      "1 組を統合しました。",
    );
  };
  await merge();
  await page
    .getByTestId("toast")
    .getByRole("button", { name: "元に戻す" })
    .click();
  await expect(page.getByTestId("toast")).toContainText("元に戻しました。");
  await shownAs(page, original, "120x240");
  await shownAs(page, retouch, "720x240");

  // Merged for good: the retouch, shown, is upright (its own 0).
  await merge();
  await openPhoto(page, "/mock/turn-merge", "m.png");
  await page
    .getByRole("radio", { name: "m-Edit.png を公開サイトに表示" })
    .check();
  await expect(page.getByTestId("toast")).toContainText(
    "公開サイトに表示する画像を変えました。",
  );
  await shownAs(page, original, "720x240");
  await page.getByRole("radio", { name: "m.png を公開サイトに表示" }).check();
  await shownAs(page, original, "120x240");
});
