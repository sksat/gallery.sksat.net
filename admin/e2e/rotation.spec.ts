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
