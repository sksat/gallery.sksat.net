import { expect, test } from "@playwright/test";

// Fixture (e2e/fixture.sql): camera 1 = VirtualLens2 (on media 2),
// camera 2 = PENTAX SP (no photos).

const row = (page: import("@playwright/test").Page, name: string) =>
  page.getByRole("listitem").filter({ hasText: name });

test("cameras: the list shows each camera with its photo count", async ({
  page,
}) => {
  await page.goto("/camera/");
  await expect(
    page.getByRole("heading", { name: /^カメラ/, level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "カメラ", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(row(page, "VirtualLens2")).toContainText("virtuallens2");
  await expect(row(page, "VirtualLens2")).toContainText("1 枚");
  await expect(row(page, "PENTAX SP")).toContainText("0 枚");
});

test("cameras: create, then edit the new camera", async ({ page }) => {
  // Unique per run so a reused local server (reuseExistingServer) does not
  // hit the slug's UNIQUE constraint on a second run.
  const slug = `e2e-${Date.now().toString(36)}`;

  await page.goto("/camera/");
  await page.getByRole("link", { name: "カメラを追加" }).click();
  await expect(
    page.getByRole("heading", { name: "カメラを追加" }),
  ).toBeVisible();

  await page.getByLabel("名前", { exact: true }).fill("E2E Phone");
  await page.getByLabel("スラッグ (URL)").fill(slug);
  await page.getByLabel("種類", { exact: true }).selectOption("phone");
  await page.getByLabel("メーカー", { exact: true }).fill("Google");
  await page
    .getByLabel("メーカーの Web サイト")
    .fill("https://store.google.com/");
  await page.getByLabel("機種", { exact: true }).fill("Pixel 9");
  await page.getByRole("button", { name: "追加", exact: true }).click();

  await expect(page).toHaveURL(/\/camera\/\d+\/\?created=1$/);
  await expect(page.getByText("カメラを追加しました。")).toBeVisible();
  await expect(page.getByLabel("スラッグ (URL)")).toHaveValue(slug);
  await expect(page.getByLabel("種類", { exact: true })).toHaveValue("phone");
  await expect(page.getByLabel("メーカーの Web サイト")).toHaveValue(
    "https://store.google.com/",
  );

  await page.getByLabel("説明", { exact: true }).fill("Edited by E2E");
  await page.getByLabel("製品ページ").fill("https://example.com/pixel");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText(/ に保存しました。$/)).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("説明", { exact: true })).toHaveValue(
    "Edited by E2E",
  );
  await expect(page.getByLabel("製品ページ")).toHaveValue(
    "https://example.com/pixel",
  );

  await page.goto("/camera/");
  await expect(row(page, "E2E Phone")).toContainText(slug);
  await expect(row(page, "E2E Phone")).toContainText("スマートフォン");
});

const caption = (page: import("@playwright/test").Page, n: number) =>
  page.getByRole("textbox", {
    name: `画像 ${n} のキャプション`,
    exact: true,
  });

/** The path form, folded away while uploads are set up. */
const openAddByPath = async (page: import("@playwright/test").Page) => {
  const details = page.getByTestId("add-by-path");
  if ((await details.getAttribute("open")) === null) {
    await details.getByText("パスで追加").click();
  }
};

test("cameras: the fixture camera lists its images in order", async ({
  page,
}) => {
  await page.goto("/camera/1/");
  const images = page.getByTestId("camera-image");
  await expect(images).toHaveCount(2);
  await expect(images.nth(0)).toContainText("/camera/virtuallens2/front.png");
  await expect(caption(page, 1)).toHaveValue("Front");
  await expect(images.nth(1)).toContainText("/camera/virtuallens2/ui.png");
  // Thumbnails are off in E2E: placeholders, never the originals.
  await expect(images.getByTestId("thumb-placeholder")).toHaveCount(2);
});

test("cameras: the camera's photos, and taking it off some (undo)", async ({
  page,
}) => {
  await page.goto("/camera/1/");
  const section = page.getByTestId("camera-photos");
  await expect(section.getByRole("heading")).toHaveText("写真 (1)");
  const photo = section.getByTestId("camera-photo");
  await expect(photo).toContainText("vrchat1.png");
  await expect(photo.getByRole("link")).toHaveAttribute("href", "/media/2/");

  await photo.getByRole("checkbox", { name: "vrchat1.png を選ぶ" }).check();
  const bar = page.getByTestId("camera-photos-bar");
  await expect(bar).toContainText("1 件選択");
  await bar.getByRole("button", { name: "カメラを外す" }).click();
  await expect(page.getByText("1 枚からカメラを外しました。")).toBeVisible();
  await expect(section.getByRole("heading")).toHaveText("写真 (0)");
  await expect(bar).toHaveCount(0);

  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByText("元に戻しました。")).toBeVisible();
  await expect(section.getByRole("heading")).toHaveText("写真 (1)");
});

test("cameras: add, reorder, caption and remove images", async ({ page }) => {
  const slug = `e2e-img-${Date.now().toString(36)}`;
  await page.goto("/camera/new/");
  await page.getByLabel("名前", { exact: true }).fill("E2E Images");
  await page.getByLabel("スラッグ (URL)").fill(slug);
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(page.getByText("カメラを追加しました。")).toBeVisible();

  const images = page.getByTestId("camera-image");
  const path = page.getByLabel("パス", { exact: true });
  const add = async (file: string, caption = "") => {
    await openAddByPath(page);
    await path.fill(file);
    await page.getByLabel("キャプション", { exact: true }).fill(caption);
    await page.getByRole("button", { name: "追加", exact: true }).click();
  };

  await add("/camera/e2e/a.png", "A");
  await expect(images).toHaveCount(1);
  // Cleared after a successful add.
  await expect(path).toHaveValue("");
  await add("/camera/e2e/b.jpg");
  await expect(images).toHaveCount(2);
  await expect(images.nth(1)).toContainText("/camera/e2e/b.jpg");

  await page.getByRole("button", { name: "画像 2 を上へ" }).click();
  await expect(images.nth(0)).toContainText("/camera/e2e/b.jpg");
  await expect(
    page.getByRole("button", { name: "画像 1 を上へ" }),
  ).toBeDisabled();

  await caption(page, 1).fill("B side");
  // Saved on leaving the field; wait for it before reloading.
  await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        !r.url().includes("/api/metadata/") &&
        !r.url().includes("/api/resized"),
    ),
    caption(page, 1).blur(),
  ]);

  await page.reload();
  await expect(images.nth(0)).toContainText("/camera/e2e/b.jpg");
  await expect(caption(page, 1)).toHaveValue("B side");
  await expect(caption(page, 2)).toHaveValue("A");

  // Duplicate and unsafe paths are refused.
  await add("/camera/e2e/b.jpg");
  await expect(page.getByRole("alert")).toContainText(
    "はもう追加されています",
  );
  await add("/camera/../secret.png");
  await expect(page.getByRole("alert")).toContainText(
    "パスは /camera/<スラッグ>/front.png のように",
  );
  await expect(images).toHaveCount(2);
  // A rejected path stays in the field to be fixed.
  await expect(path).toHaveValue("/camera/../secret.png");

  await page.getByRole("button", { name: "画像 2 を外す" }).click();
  await expect(images).toHaveCount(1);
  await expect(images.nth(0)).toContainText("/camera/e2e/b.jpg");
  // The earlier add error does not linger after a later action.
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("cameras: a too long image path is caught before submitting", async ({
  page,
}) => {
  await page.goto("/camera/1/");
  let posts = 0;
  page.on("request", (r) => {
    // (The background metadata reader and resized-copy maker post on
    // their own.)
    if (
      r.method() === "POST" &&
      !r.url().includes("/api/metadata/") &&
      !r.url().includes("/api/resized")
    ) {
      posts++;
    }
  });
  // 490 chars fits on its own, but not with /camera/virtuallens2/ in front.
  const name = "a".repeat(486) + ".png";
  await openAddByPath(page);
  const path = page.getByLabel("パス", { exact: true });
  await path.fill(name);
  await expect(page.getByTestId("image-path-error")).toHaveText(
    "前に /camera/virtuallens2/ を付けるとパスが 511 文字になります。500 文字までです。",
  );
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await page.waitForTimeout(300);
  expect(posts).toBe(0);
  await expect(page.getByTestId("camera-image")).toHaveCount(2);

  // Shortened: the message goes away.
  await path.fill("front2.png");
  await expect(page.getByTestId("image-path-error")).toHaveText("");
});

test("cameras: a taken slug is rejected with a message", async ({ page }) => {
  await page.goto("/camera/new/");
  await page.getByLabel("名前", { exact: true }).fill("Duplicate");
  await page.getByLabel("スラッグ (URL)").fill("virtuallens2");
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "スラッグ「virtuallens2」はほかのカメラが使っています",
  );
  await expect(page).toHaveURL(/\/camera\/new\/$/);
});

test("cameras: an invalid slug is rejected by the server", async ({ page }) => {
  // The input's `pattern` stops a browser submit; drop it to prove
  // validateCamera runs server-side too.
  await page.goto("/camera/new/");
  await page
    .getByLabel("スラッグ (URL)")
    .evaluate((el) => el.removeAttribute("pattern"));
  await page.getByLabel("名前", { exact: true }).fill("Bad slug");
  await page.getByLabel("スラッグ (URL)").fill("Bad Slug");
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("スラッグに使えるのは");
});

test("media edit: a photo can be linked to a camera and back to none", async ({
  page,
}) => {
  try {
    await page.goto("/media/3/");
    const select = page.getByLabel("カメラ", { exact: true });
    await expect(select).toHaveValue("");
    await select.selectOption({ label: "PENTAX SP" });
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.getByText(/ に保存しました。/)).toBeVisible();

    await page.reload();
    await expect(page.getByLabel("カメラ", { exact: true })).toHaveValue("2");

    await page.goto("/camera/");
    await expect(row(page, "PENTAX SP")).toContainText("1 枚");
  } finally {
    // Restore so other specs on the same server see the fixture as-is.
    await page.goto("/media/3/");
    await page.getByLabel("カメラ", { exact: true }).selectOption("");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.getByText(/ に保存しました。/)).toBeVisible();
  }
});

test("PATCH /api/media/[id]: an unknown camera_id is a 400, not a 500", async ({
  request,
  baseURL,
}) => {
  const res = await request.fetch(`${baseURL}/api/media/3/`, {
    method: "PATCH",
    headers: { origin: baseURL!, "content-type": "application/json" },
    data: { camera_id: 999 },
  });
  expect(res.status()).toBe(400);
  expect(await res.json()).toEqual({ error: "unknown camera_id" });
});

test("media edit: the camera select preselects the row's camera", async ({
  page,
}) => {
  await page.goto("/media/2/");
  await expect(page.getByLabel("カメラ", { exact: true })).toHaveValue("1");
});
