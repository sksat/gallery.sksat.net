import { expect, test, type Page } from "@playwright/test";
import { dropZoneOf, folderNameField, tile } from "./files-helpers";

// Files view of /media (?view=files&dir=...). Fixture: 5 rows, all under
// /mock/ (2 Real, 3 VRChat).

test("media files: switch view, choose a folder, open a photo", async ({
  page,
}) => {
  await page.goto("/media/");
  const views = page.getByRole("navigation", { name: "表示" });
  await expect(views.getByRole("link", { name: "一覧" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await views.getByRole("link", { name: "ファイル" }).click();
  await expect(page).toHaveURL(/\/media\/\?view=files$/);
  await expect(page.locator("table")).toHaveCount(0);

  const tree = page.getByRole("navigation", { name: "フォルダ", exact: true });
  await expect(tree.getByRole("link", { name: /^ファイル/ })).toHaveAttribute(
    "aria-current",
    "location",
  );
  // The root has no files of its own, just the "mock" folder.
  await expect(page.getByTestId("file-tile")).toHaveCount(0);
  await expect(page.getByTestId("folder-tile")).toHaveText(/mock.*3 \/ 5 公開/);

  await tree.getByRole("link", { name: /^mock/ }).click();
  await expect(page).toHaveURL(/\/media\/\?view=files&dir=\/mock$/);
  await expect(tree.getByRole("link", { name: /^mock/ })).toHaveAttribute(
    "aria-current",
    "location",
  );
  const tiles = page.getByTestId("file-tile");
  await expect(tiles).toHaveCount(5);
  // Sorted by file name, names under the tiles.
  await expect(tiles.first()).toContainText("real1.png");
  await expect(tiles.last()).toContainText("vrchat3.png");

  // The view and folder survive a reload.
  await page.reload();
  await expect(page.getByTestId("file-tile")).toHaveCount(5);

  await tiles.filter({ hasText: "vrchat1.png" }).click();
  await expect(page).toHaveURL(/\/media\/2\/\?back=/);
  await expect(page.getByRole("heading", { name: "#2 を編集" })).toBeVisible();

  // ...and back, with the browser.
  await page.goBack();
  await expect(page).toHaveURL(/dir=\/mock$/);
  await expect(page.getByTestId("file-tile")).toHaveCount(5);

  // ...and with the page's own "← 写真" link, which keeps the files view
  // and folder instead of dropping back to the list.
  await tiles.filter({ hasText: "vrchat1.png" }).click();
  await page.getByRole("link", { name: "← 写真" }).click();
  // (#m-2: the list scrolls back to the photo.)
  await expect(page).toHaveURL(/\/media\/\?view=files&dir=\/mock#m-2$/);
  await expect(page.getByTestId("file-tile")).toHaveCount(5);
});

test("media files: the tree is keyboard navigable", async ({ page }) => {
  await page.goto("/media/?view=files");
  const tree = page.getByRole("navigation", { name: "フォルダ", exact: true });
  await tree.getByRole("link", { name: /^ファイル/ }).focus();
  await page.keyboard.press("Tab");
  await expect(tree.getByRole("link", { name: /^mock/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/dir=\/mock$/);
  await expect(page.getByTestId("file-tile")).toHaveCount(5);
});

test("media files: the filter applies and keeps the view and folder", async ({
  page,
}) => {
  await page.goto("/media/?view=files&dir=/mock");
  await page.locator('select[name="platform"]').selectOption("VRChat");
  await page.getByRole("button", { name: "絞り込む" }).click();
  // (A GET form escapes the slash; both spellings are the same query.)
  await expect(page).toHaveURL(/view=files&dir=(\/|%2F)mock&platform=VRChat/);
  await expect(page.getByTestId("file-tile")).toHaveCount(3);
  const tree = page.getByRole("navigation", { name: "フォルダ", exact: true });
  await expect(tree.getByRole("link", { name: /^mock/ })).toContainText("3");

  // Switching to the list keeps the filter, not the folder.
  await page
    .getByRole("navigation", { name: "表示" })
    .getByRole("link", { name: "一覧" })
    .click();
  await expect(page).toHaveURL(/\/media\/\?platform=VRChat$/);
  await expect(page.locator("table tbody tr")).toHaveCount(3);
});

test("media files: a photo's camera on its tile and in the list's column", async ({
  page,
}) => {
  await page.goto("/media/?view=files&dir=/mock");
  // Fixture photo 2 (vrchat1.png) was taken with VirtualLens2; photo 1
  // (real1.png) has no camera.
  const tile = (name: string) => page.getByRole("option", { name });
  await expect(tile("vrchat1.png").getByTestId("camera-label")).toHaveText(
    "カメラ: VirtualLens2",
  );
  await expect(tile("real1.png").getByTestId("camera-label")).toHaveCount(0);

  await page.getByRole("button", { name: "リスト" }).click();
  await expect(page.locator("[data-file-browser]")).toHaveAttribute(
    "data-layout",
    "list",
  );
  await expect(
    page.getByTestId("drop-zone").getByText("カメラ", { exact: true }),
  ).toBeVisible();
  await expect(tile("vrchat1.png").getByTestId("camera-cell")).toHaveText(
    "VirtualLens2",
  );
  await expect(tile("real1.png").getByTestId("camera-cell")).toHaveText("—");
});

test("media files: an unknown folder says so", async ({ page }) => {
  await page.goto("/media/?view=files&dir=/nope");
  await expect(
    page.getByRole("heading", { name: "フォルダが見つかりません" }),
  ).toBeVisible();
});

// Folders made here stay in the shared D1 for later spec files, so they are
// created inside /mock (nothing else counts the folder tiles there).
test("media files: create an empty folder", async ({ page }) => {
  await page.goto("/media/?view=files&dir=/mock");
  // Made at once under a default name, typed over in its tile; the
  // toolbar stays as it is.
  await page.getByRole("button", { name: "新しいフォルダ" }).click();
  const field = tile(page, "new-folder").getByRole("textbox", {
    name: "フォルダ名",
  });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("new-folder");
  expect(
    await field.evaluate((el: HTMLInputElement) => [
      el.selectionStart,
      el.selectionEnd,
    ]),
  ).toEqual([0, "new-folder".length]);
  await expect(page.getByText("new-folder を作りました。")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "新しいフォルダ" }),
  ).toBeVisible();
  await field.fill(" new-1 ");
  await field.press("Enter");
  await expect(page.getByText("new-1 を作りました。")).toBeVisible();
  await expect(tile(page, "new-1")).toBeFocused();
  await expect(tile(page, "new-folder")).toHaveCount(0);
  const tree = page.getByRole("navigation", { name: "フォルダ", exact: true });
  await expect(tree.getByRole("link", { name: /^new-1/ })).toContainText("0");

  // Survives a reload, and opens empty.
  await page.goto("/media/?view=files&dir=/mock");
  await expect(
    page.getByTestId("folder-tile").filter({ hasText: "new-1" }),
  ).toHaveText(/new-1.*0 \/ 0 公開/);
  await expect(page.getByTestId("file-tile")).toHaveCount(5);
  await tile(page, "new-1").click();
  await expect(page).toHaveURL(/\/media\/\?view=files&dir=\/mock\/new-1$/);
  await expect(
    page.getByRole("heading", { name: "このフォルダは空です" }),
  ).toBeVisible();
});

/** Hold the page's code (not its HTML) until the returned function is called. */
const holdCode = async (page: Page) => {
  let release!: () => void;
  const released = new Promise<void>((r) => (release = r));
  await page.route("**/build/*.js", async (route) => {
    await released;
    await route.continue();
  });
  return release;
};

/** 新しいフォルダ went through: its name is being typed. Take it away again. */
const expectNewFolderAndUndo = async (page: Page) => {
  await expect(folderNameField(page)).toBeFocused();
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByText("元に戻しました。")).toBeVisible();
};

for (const [device, viewport] of [
  ["desktop", { width: 1280, height: 720 }],
  ["phone", { width: 390, height: 844 }],
] as const) {
  test(`media files: a press while the page starts is not lost (${device})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const release = await holdCode(page);
    await page.goto("/media/?view=files&dir=/mock", {
      waitUntil: "domcontentloaded",
    });
    const button = page.getByRole("button", { name: "新しいフォルダ" });
    const before = await button.boundingBox();
    await button.hover();
    await page.mouse.down();
    release();
    // The page's visible tasks have run, between the press and its release:
    // nothing they show may move the button from under the pointer.
    await dropZoneOf(page, "/mock");
    await expect(page.getByTestId("upload-folder")).toBeVisible();
    expect(await button.boundingBox()).toEqual(before);
    await page.mouse.up();
    await expectNewFolderAndUndo(page);
  });
}

test("media files: a click before the page's code has loaded is not lost", async ({
  page,
}) => {
  const release = await holdCode(page);
  await page.goto("/media/?view=files&dir=/mock", {
    waitUntil: "domcontentloaded",
  });
  await page.getByRole("button", { name: "新しいフォルダ" }).click();
  release();
  await expectNewFolderAndUndo(page);
});

test("media files: a new folder's name that is taken, then Esc and undo", async ({
  page,
}) => {
  await page.goto("/media/?view=files&dir=/mock");
  await page.getByRole("button", { name: "新しいフォルダ" }).click();
  const field = folderNameField(page);
  await expect(field).toHaveValue("new-folder");
  // Taken (the test above): refused with the reason, the field stays.
  await field.fill("new-1");
  await field.press("Enter");
  await expect(page.getByRole("alert").first()).toContainText(
    "/mock/new-1 はすでにあります",
  );
  await expect(field).toHaveValue("new-1");
  // The folder is still there, and 元に戻す still takes it away.
  await expect(page.getByRole("button", { name: "元に戻す" })).toBeVisible();
  // Esc keeps the name it was made with.
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(tile(page, "new-folder")).toBeFocused();

  // The next one takes the next free name.
  await page.getByRole("button", { name: "新しいフォルダ" }).click();
  await expect(field).toHaveValue("new-folder-2");
  await field.press("Escape");
  await expect(tile(page, "new-folder-2")).toHaveCount(1);
  // 元に戻す takes the last one away again.
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByText("元に戻しました。")).toBeVisible();
  await expect(tile(page, "new-folder-2")).toHaveCount(0);
  await expect(tile(page, "new-folder")).toHaveCount(1);

  // Also while a name is being typed: the folder goes, not renamed first.
  await page.getByRole("button", { name: "新しいフォルダ" }).click();
  await expect(field).toHaveValue("new-folder-2");
  await field.fill("typed");
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByText("元に戻しました。")).toBeVisible();
  await expect(field).toHaveCount(0);
  await expect(tile(page, "new-folder-2")).toHaveCount(0);
  await expect(tile(page, "typed")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("media files: a folder's name in its tile with F2, checked as typed", async ({
  page,
}) => {
  await page.goto("/media/?view=files&dir=/mock");
  await tile(page, "new-folder").focus();
  await page.keyboard.press("F2");
  const field = folderNameField(page);
  await expect(field).toBeFocused();
  await page.keyboard.type("../etc");
  await page.keyboard.press("Enter");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(tile(page, "new-folder").getByRole("alert")).toContainText(
    "英数字",
  );
  // Typing again clears it.
  await field.fill("renamed-1");
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  // Leaving the field (a click elsewhere) commits it.
  await page.getByRole("heading", { level: 1 }).click();
  await expect(page.getByText("renamed-1 に名前を変えました。")).toBeVisible();
  await expect(tile(page, "renamed-1")).toHaveCount(1);
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(tile(page, "new-folder")).toHaveCount(1);
});

test("media files: a new folder while a filter is on shows the folder unfiltered", async ({
  page,
}) => {
  await page.goto("/media/?view=files&dir=/mock&platform=Real");
  await expect(page.getByTestId("file-tile")).toHaveCount(2);
  await page.getByRole("button", { name: "新しいフォルダ" }).click();
  // An empty folder shows only without a filter.
  await expect(page).toHaveURL(/\?view=files&dir=\/mock$/);
  const field = folderNameField(page);
  await expect(field).toBeFocused();
  await field.fill("from-filter");
  await field.press("Enter");
  await expect(tile(page, "from-filter")).toBeFocused();
});

test.describe("media files on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("create a folder", async ({ page }) => {
    await page.goto("/media/?view=files&dir=/mock");
    const button = page.getByRole("button", { name: "新しいフォルダ" });
    // Full width, a comfortable tap target.
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await button.click();
    const field = folderNameField(page);
    await expect(field).toBeFocused();
    expect((await field.boundingBox())?.height).toBeGreaterThanOrEqual(40);
    // 16px: iOS does not zoom in on it.
    expect(await field.evaluate((el) => getComputedStyle(el).fontSize)).toBe(
      "16px",
    );
    await field.fill("phone-1");
    // The keyboard's 完了: the field loses the focus.
    await field.blur();
    await expect(page.getByText("phone-1 を作りました。")).toBeVisible();
    await tile(page, "phone-1").click();
    await expect(page).toHaveURL(/dir=\/mock\/phone-1$/);
    await expect(
      page.getByRole("heading", { name: "このフォルダは空です" }),
    ).toBeVisible();
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });

  test("the tree is collapsed behind a disclosure", async ({ page }) => {
    await page.goto("/media/?view=files");
    const tree = page.getByRole("navigation", { name: "フォルダ", exact: true });
    const disclosure = page.locator("details", { hasText: "フォルダ" });
    await expect(disclosure).not.toHaveAttribute("open");
    await expect(tree).toBeHidden();

    await page.locator("summary", { hasText: "フォルダ" }).click();
    await tree.getByRole("link", { name: /^mock/ }).click();
    await expect(page).toHaveURL(/dir=\/mock$/);
    await expect(page.getByTestId("file-tile")).toHaveCount(5);
    // Closed again, so the grid is not pushed down by the tree.
    await expect(disclosure).not.toHaveAttribute("open");

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
});

test("media files: sizes, public counts and the visibility tabs", async ({
  page,
}) => {
  await page.goto("/media/?view=files&dir=/mock");
  await expect(page.getByTestId("folder-total")).toHaveText(
    "このフォルダ 5 件 (3 件公開) · 30.0 MB",
  );
  const tiles = page.getByTestId("file-tile");
  await expect(
    tiles.filter({ hasText: "vrchat2.png" }).getByTestId("visibility-badge"),
  ).toHaveText("限定公開");
  await expect(tiles.filter({ hasText: "vrchat3.png" })).toContainText(
    "6.00 MB",
  );

  const tabs = page.getByRole("navigation", { name: "公開範囲で絞り込む" });
  await tabs.getByRole("link", { name: "公開のみ", exact: true }).click();
  await expect(page).toHaveURL(/visibility=public/);
  await expect(tiles).toHaveCount(3);
  // The folder's own numbers, not the filtered ones.
  await expect(page.getByTestId("folder-total")).toHaveText(
    "このフォルダ 5 件 (3 件公開) · 30.0 MB",
  );
  await tabs.getByRole("link", { name: "限定公開のみ" }).click();
  await expect(tiles).toHaveCount(1);
  await expect(tiles.getByTestId("visibility-badge")).toHaveText("限定公開");
  await expect(
    tabs.getByRole("link", { name: "限定公開のみ" }),
  ).toHaveAttribute("aria-current", "true");
  await tabs.getByRole("link", { name: "非公開のみ" }).click();
  await expect(tiles).toHaveCount(1);
  await expect(tiles.getByTestId("visibility-badge")).toHaveText("非公開");
  await tabs.getByRole("link", { name: "すべて" }).click();
  await expect(tiles).toHaveCount(5);
});
