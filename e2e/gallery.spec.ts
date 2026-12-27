import { test, expect, type Page } from "@playwright/test";

import { openInOverlay } from "./open-photo";

// Test data: e2e/fixture.sql, served by the API Worker (see
// public/test-media/README.md). Public photos, by public id:
//   reaxxxxxxa Real   [film]          2023-12-01
//   vrcxxxxxxa VRChat [VRChat]        2023-12-02
//   reaxxxxxxb Real   [night]         2023-12-03
//   vrcxxxxxxb VRChat [VRChat, night] 2023-12-04
//   vrcxxxxxxc Neos VR [VRChat]       2023-12-05
//   vdxxxxxxxa VRChat [VRChat]        undated (a video)
// plus unxxxxxxxx (unlisted) and pvxxxxxxxx (private), which must never
// show up in the grid, the tag counts or the arrow-key order.

const chip = (page: Page, tag: string) =>
  page.getByTestId("tag-chip").filter({ hasText: new RegExp(`^${tag}\\d+$`) });

test("gallery: a platform the owner added is a tag by its name", async ({
  page,
}) => {
  await page.goto("/");
  const images = page.getByTestId("gallery-image");
  await expect(images.first()).toBeVisible({ timeout: 10000 });
  await expect(chip(page, "Neos VR")).toHaveText(/^Neos VR1$/);
  await chip(page, "Neos VR").click();
  await expect(images).toHaveCount(1);
  await expect(page).toHaveURL(/\/\?tag=Neos(\+|%20)VR$/);
  await images.first().dispatchEvent("click");
  await expect(page).toHaveURL(/\/photo\/vrcxxxxxxc\//);
});

test("gallery: filter by tags with AND / OR", async ({ page }) => {
  await page.goto("/");

  const images = page.getByTestId("gallery-image");
  const count = page.getByTestId("result-count");
  await expect(images.first()).toBeVisible({ timeout: 10000 });

  // No tag selected → every photo
  await expect(images).toHaveCount(6);
  await expect(count).toHaveText("6 枚");

  // "Real" is just a tag (from the platform field)
  await chip(page, "Real").click();
  await expect(chip(page, "Real")).toHaveAttribute("aria-pressed", "true");
  await expect(images).toHaveCount(2);
  await expect(page).toHaveURL(/\/\?tag=Real$/);

  // Second tag → AND by default: Real ∧ night = photo 2
  await chip(page, "night").click();
  await expect(images).toHaveCount(1);
  await expect(page).toHaveURL(/\/\?tag=Real&tag=night$/);

  // OR: Real ∨ night = photos 0, 2, 3
  await page.getByLabel("どれかを含む").check();
  await expect(images).toHaveCount(3);
  await expect(page).toHaveURL(/\/\?tag=Real&tag=night&mode=or$/);

  // Clear → back to everything with a bare URL
  await page.getByRole("button", { name: "クリア" }).click();
  await expect(images).toHaveCount(6);
  await expect(page).toHaveURL(/\/$/);
});

test("gallery: view and navigate photos within the filter", async ({ page }) => {
  await page.goto("/?tag=Real&tag=night&mode=or");

  const images = page.getByTestId("gallery-image");
  await expect(images).toHaveCount(3, { timeout: 10000 });
  await expect(chip(page, "Real")).toHaveAttribute("aria-pressed", "true");
  await expect(chip(page, "night")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("どれかを含む")).toBeChecked();

  // Click first image (newest first: photo 3) → overlay appears, URL keeps
  // the filter.
  // dispatchEvent bypasses DOM hit testing (metadata overlay covers tiny test images)
  await images.first().dispatchEvent("click");
  const overlay = page.getByTestId("overlay");
  await expect(overlay).toBeVisible();
  await expect(page).toHaveURL(
    /\/photo\/vrcxxxxxxb\/\?tag=Real&tag=night&mode=or$/,
  );

  // ArrowRight walks the filtered set in display order
  // (vrcxxxxxxb → reaxxxxxxb → reaxxxxxxa), skipping vrcxxxxxxa
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\/photo\/reaxxxxxxb\/\?/);
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\/photo\/reaxxxxxxa\/\?/);

  // At the boundary → stays on the same photo
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\/photo\/reaxxxxxxa\/\?/);

  // ArrowLeft → back
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(/\/photo\/reaxxxxxxb\/\?/);

  // Close overlay by clicking the dark area (top-left corner, outside the image)
  await overlay.click({ position: { x: 5, y: 5 } });
  await expect(overlay).not.toBeVisible();
  await expect(page).toHaveURL(/\/\?tag=Real&tag=night&mode=or$/);
  await expect(images).toHaveCount(3);

  // Esc closes it too.
  await images.first().dispatchEvent("click");
  await expect(overlay).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(overlay).not.toBeVisible();
  await expect(page).toHaveURL(/\/\?tag=Real&tag=night&mode=or$/);
});

test("gallery: browser Back closes the photo without reloading", async ({
  page,
}) => {
  // Start unfiltered so Back lands on a URL different from the loaded one.
  await page.goto("/");

  const images = page.getByTestId("gallery-image");
  await expect(images).toHaveCount(6, { timeout: 10000 });
  await chip(page, "VRChat").click();
  await expect(images).toHaveCount(4);

  // A full reload would drop this marker.
  await page.evaluate(() => {
    (window as unknown as { __noReload: boolean }).__noReload = true;
  });

  await images.first().dispatchEvent("click");
  const overlay = page.getByTestId("overlay");
  await expect(overlay).toBeVisible();
  await expect(page).toHaveURL(/\/photo\/vrcxxxxxxc\/\?tag=VRChat$/);

  // ArrowRight replaces the entry, so one Back returns to the list.
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\/photo\/vrcxxxxxxb\/\?tag=VRChat$/);

  await page.goBack();
  await expect(overlay).not.toBeVisible();
  await expect(page).toHaveURL(/\/\?tag=VRChat$/);
  await expect(images).toHaveCount(4);
  expect(
    await page.evaluate(
      () => (window as unknown as { __noReload?: boolean }).__noReload,
    ),
  ).toBe(true);
});

test("gallery: the overlay is on the photo's URL, over the list", async ({
  page,
}) => {
  await page.goto("/?tag=VRChat");
  const images = page.getByTestId("gallery-image");
  await expect(images).toHaveCount(4, { timeout: 10000 });
  const length = () => page.evaluate(() => history.length);
  const before = await length();
  await page.evaluate(() => {
    (window as unknown as { __noReload: boolean }).__noReload = true;
  });
  const noReload = () =>
    page.evaluate(
      () => (window as unknown as { __noReload?: boolean }).__noReload,
    );

  // Opening pushes the photo's own URL (a path the analytics beacon sees),
  // with the list in its query.
  await images.first().dispatchEvent("click");
  const overlay = page.getByTestId("overlay");
  await expect(overlay).toBeVisible();
  await expect(page).toHaveURL(/\/photo\/vrcxxxxxxc\/\?tag=VRChat$/);
  expect(await length()).toBe(before + 1);

  // Closing goes back to the list entry: no new entry, and Forward
  // reopens the photo.
  await overlay.click({ position: { x: 5, y: 5 } });
  await expect(overlay).toHaveCount(0);
  await expect(page).toHaveURL(/\/\?tag=VRChat$/);
  expect(await length()).toBe(before + 1);
  await page.goForward();
  await expect(overlay).toBeVisible();
  await expect(page).toHaveURL(/\/photo\/vrcxxxxxxc\/\?tag=VRChat$/);
  await expect(images).toHaveCount(4);
  expect(await noReload()).toBe(true);

  // A reload of that URL shows the same: the photo over the same list.
  await page.reload();
  await expect(overlay).toBeVisible({ timeout: 10000 });
  await expect(images).toHaveCount(4);
  await expect(page.getByTestId("photo-detail")).toHaveCount(0);

  // The reloaded page took over the entries the gallery pushed: Back from
  // it shows the list again.
  await page.goBack();
  await expect(page).toHaveURL(/\/\?tag=VRChat$/);
  await expect(overlay).toHaveCount(0);
  await expect(images).toHaveCount(4, { timeout: 10000 });
});

test("gallery: the photo URL loaded as it is opens the photo over the list", async ({
  page,
}) => {
  await page.goto("/photo/vrcxxxxxxb/");
  const overlay = page.getByTestId("overlay");
  const images = page.getByTestId("gallery-image");
  // The whole gallery behind the photo, as after a click on its tile.
  await expect(overlay).toBeVisible({ timeout: 10000 });
  await expect(images).toHaveCount(6);
  await expect(page.getByTestId("result-count")).toHaveText("6 枚");
  await expect(page.getByTestId("photo-detail")).toHaveCount(0);
  await expect(page.locator('head meta[name="robots"]')).toHaveCount(0);
  await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
    "href",
    /\/photo\/vrcxxxxxxb\/$/,
  );

  // The arrows step through the list.
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\/photo\/reaxxxxxxb\/$/);
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(/\/photo\/vrcxxxxxxb\/$/);

  // There is no list entry under it: closing replaces it with the list.
  const length = await page.evaluate(() => history.length);
  await overlay.click({ position: { x: 5, y: 5 } });
  await expect(overlay).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  expect(await page.evaluate(() => history.length)).toBe(length);
  await expect(images).toHaveCount(6);

  // With a list in its query, that list.
  await page.goto("/photo/vrcxxxxxxb/?tag=VRChat&sort=old");
  await expect(overlay).toBeVisible({ timeout: 10000 });
  await expect(images).toHaveCount(4);
  await expect(page.getByTestId("sort-button")).toHaveText("並び順: 古い順");
  await overlay.click({ position: { x: 5, y: 5 } });
  await expect(page).toHaveURL(/\/\?tag=VRChat&sort=old$/);
});

test("gallery: the overlay's page button and Enter open the detail page", async ({
  page,
}) => {
  for (const how of ["button", "Enter"] as const) {
    await openInOverlay(page, "vrcxxxxxxb");
    if (how === "button") await page.getByTestId("detail-link").click();
    else await page.keyboard.press("Enter");
    await expect(page.getByTestId("photo-detail")).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByTestId("overlay")).toHaveCount(0);
    await expect(page).toHaveURL(/\/photo\/vrcxxxxxxb\/detail\/$/);
    // A reload stays on the detail page.
    await page.reload();
    await expect(page.getByTestId("photo-detail")).toBeVisible({
      timeout: 10000,
    });
    await expect(page).toHaveURL(/\/photo\/vrcxxxxxxb\/detail\/$/);
    // Back from it returns to the photo open over the list, and Back again
    // to the list.
    await page.goBack();
    await expect(page).toHaveURL(/\/photo\/vrcxxxxxxb\/$/);
    await expect(page.getByTestId("overlay")).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId("gallery-image")).toHaveCount(6);
    await expect(page.getByTestId("photo-detail")).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("overlay")).toHaveCount(0);
    await expect(page.getByTestId("gallery-image")).toHaveCount(6, {
      timeout: 10000,
    });
  }
});

test("gallery: header link always clears the filter", async ({ page }) => {
  // The gallery rewrites the URL itself, so the header must not go through
  // Qwik City's SPA router, which would treat a stale "/" as the same page.
  await page.goto("/?tag=Real");
  const images = page.getByTestId("gallery-image");
  const home = page.getByRole("link", { name: "sksat gallery" });
  await expect(images).toHaveCount(2, { timeout: 10000 });

  for (const tag of ["Real", "VRChat"]) {
    if (tag !== "Real") await chip(page, tag).click();
    await expect(chip(page, tag)).toHaveAttribute("aria-pressed", "true");
    await home.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(images).toHaveCount(6);
    await expect(chip(page, tag)).toHaveAttribute("aria-pressed", "false");
  }
});

test("gallery: keys while a photo is open do not touch the filter", async ({
  page,
}) => {
  await page.goto("/?tag=Real&tag=night");
  const images = page.getByTestId("gallery-image");
  await expect(images).toHaveCount(1, { timeout: 10000 });

  // Focus the AND/OR radio, then open the photo.
  await page.getByLabel("すべて含む").focus();
  await images.first().dispatchEvent("click");
  await expect(page.getByTestId("overlay")).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\/photo\/reaxxxxxxb\/\?tag=Real&tag=night$/);
  await expect(page.getByLabel("すべて含む")).toBeChecked();
});

test("photo page: arrows still work on a photo outside the filter", async ({
  page,
}) => {
  // vrcxxxxxxa is not tagged Real (e.g. a hand-edited URL, or a reload of
  // the overlay's URL after the filter changed).
  await page.goto("/photo/vrcxxxxxxa/detail/?tag=Real");
  await expect(page.getByTestId("photo-detail")).toBeVisible({
    timeout: 10000,
  });

  // Browses all photos in display order (newest first), so the next one is
  // the oldest.
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\/photo\/reaxxxxxxa\/detail\/\?tag=Real$/);
});

test("gallery: sort order is selectable and kept in the URL", async ({
  page,
}) => {
  await page.goto("/");
  const images = page.getByTestId("gallery-image");
  await expect(images).toHaveCount(6, { timeout: 10000 });
  const order = () =>
    images.evaluateAll((els) => els.map((el) => el.getAttribute("src")));
  const button = page.getByTestId("sort-button");
  const list = page.getByRole("listbox", { name: "並び順" });
  const choose = async (name: string) => {
    await button.click();
    await list.getByRole("option", { name }).click();
    await expect(list).toBeHidden();
    await expect(button).toHaveText(`並び順: ${name}`);
  };

  // Default: newest first (fixture dates run 12-01 … 12-05 by index).
  await expect(button).toHaveText("並び順: 新しい順");
  await expect(page.getByTestId("reshuffle")).toHaveCount(0);
  const newest = await order();
  expect(newest[0]).toContain("vrchat3");

  await choose("古い順");
  await expect(page).toHaveURL(/\/\?sort=old$/);
  // The undated video stays last either way.
  const undated = newest[newest.length - 1];
  await expect
    .poll(order)
    .toEqual([...newest.slice(0, -1).reverse(), undated]);

  // Random: a seed goes into the URL, and reloading keeps the same order.
  await choose("ランダム");
  await expect(page).toHaveURL(/\/\?sort=random&seed=\d+$/);
  const shuffled = await order();
  expect([...shuffled].sort()).toEqual([...newest].sort());
  await page.reload();
  await expect(button).toHaveText("並び順: ランダム");
  await expect.poll(order).toEqual(shuffled);

  // The part beside it shuffles again, with another seed.
  const before = page.url();
  await page.getByRole("button", { name: "シャッフル" }).click();
  await expect(page).not.toHaveURL(before);
  await expect(page).toHaveURL(/\/\?sort=random&seed=\d+$/);

  // And back to a date order: no shuffling left.
  await choose("新しい順");
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(order).toEqual(newest);
  await expect(page.getByTestId("reshuffle")).toHaveCount(0);
  await choose("ランダム");

  // Opening a photo keeps the sort in the photo URL too.
  await images.first().dispatchEvent("click");
  await expect(page).toHaveURL(/\/photo\/[a-z2-9]{10}\/\?sort=random&seed=\d+$/);
});

test("gallery: the order's menu works with the keyboard", async ({ page }) => {
  await page.goto("/");
  const button = page.getByTestId("sort-button");
  const list = page.getByRole("listbox", { name: "並び順" });
  await button.focus();
  await page.keyboard.press("ArrowDown");
  await expect(list).toBeFocused();
  await expect(list.getByRole("option", { name: "新しい順" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // Esc leaves it as it was.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(button).toBeFocused();
  await expect(page).toHaveURL(/\/$/);
  await page.keyboard.press("Enter");
  await expect(list).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/\?sort=old$/);
  await expect(button).toBeFocused();
  // A click anywhere else closes it.
  await button.click();
  await expect(list).toBeVisible();
  await page.getByTestId("result-count").click();
  await expect(list).toBeHidden();
});

test("gallery: keys in quick succession are taken in their order", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("sort-button").click();
  const list = page.getByRole("listbox", { name: "並び順" });
  await expect(list).toBeFocused();
  // With no time between them, as when their handler is still loading.
  await list.evaluate((el) => {
    for (const key of ["ArrowDown", "ArrowDown", "ArrowUp", "Enter"])
      el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
  await expect(page).toHaveURL(/\/\?sort=old$/);
});

test("gallery: direct navigation to /photo/{id}", async ({ page }) => {
  // Navigate directly to a photo (VRChat image in test fixture)
  await page.goto("/photo/vrcxxxxxxa/detail/");
  // A listed photo's page may be indexed.
  await expect(page.locator('head meta[name="robots"]')).toHaveCount(0);

  // The photo's own page, with the image
  const overlay = page.getByTestId("photo-detail");
  await expect(overlay).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId("overlay")).toHaveCount(0);
  // The full-size image is fetched (with a progress bar), then stacked over
  // the thumbnail as a blob: URL — even though this page was rendered on
  // the server.
  const full = overlay.getByTestId("overlay-image");
  await expect(full).toHaveAttribute("src", /^blob:/);
  await expect
    .poll(() =>
      full.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
    )
    .toBeGreaterThan(0);
  // The bar reached 100% and faded out.
  const bar = overlay.getByTestId("overlay-progress");
  await expect(bar).toHaveClass(/opacity-0/);
});

test("gallery: progress bar shows the download of the full-size photo", async ({
  page,
}) => {
  // Hold the full-size download so the bar can be observed mid-way.
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/test-media/mock/vrchat1.png", async (route) => {
    if (route.request().resourceType() === "fetch") await gate;
    await route.continue();
  });

  await page.goto("/photo/vrcxxxxxxa/detail/");
  const bar = page.getByTestId("overlay-progress");
  await expect(bar).toHaveClass(/opacity-100/, { timeout: 10000 });
  await expect(bar).toHaveAttribute("role", "progressbar");
  await expect(page.getByTestId("overlay-image")).toHaveCount(0);

  release();
  await expect(page.getByTestId("overlay-image")).toHaveAttribute(
    "src",
    /^blob:/,
  );
  await expect(bar).toHaveClass(/opacity-0/);
});

test("visibility: an unlisted photo opens by URL but is in no list", async ({
  page,
}) => {
  // Its URL opens it over the gallery, which does not list it.
  await page.goto("/photo/unxxxxxxxx");
  const overlay = page.getByTestId("overlay");
  await expect(overlay).toBeVisible({ timeout: 10000 });
  await expect(overlay.locator("img").first()).toHaveAttribute(
    "src",
    /\/mock\/unlisted\.png$/,
  );
  await expect(page.getByTestId("gallery-image")).toHaveCount(6);
  await expect(page.getByTestId("result-count")).toHaveText("6 枚");
  // Kept out of search; listed photos are not.
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex",
  );
  // In no previous / next order: the arrows do nothing.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/photo\/unxxxxxxxx\/$/);
  await expect(overlay.locator("img").first()).toHaveAttribute(
    "src",
    /\/mock\/unlisted\.png$/,
  );
  // Its detail page is a click away; closing goes to the gallery.
  await expect(page.getByTestId("detail-link")).toHaveAttribute(
    "href",
    "/photo/unxxxxxxxx/detail/",
  );
  await overlay.click({ position: { x: 5, y: 5 } });
  await expect(overlay).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("gallery-image")).toHaveCount(6);

  // Its detail page, likewise kept out of search.
  await page.goto("/photo/unxxxxxxxx/detail/");
  const detail = page.getByTestId("photo-detail");
  await expect(detail).toBeVisible({ timeout: 10000 });
  await expect(detail.locator("img").first()).toHaveAttribute(
    "src",
    /\/mock\/unlisted\.png$/,
  );
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex",
  );

  // Nor in the previous / next order: no links, the arrows do nothing.
  await expect(page.getByTestId("prev-link")).toHaveCount(0);
  await expect(page.getByTestId("next-link")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/photo\/unxxxxxxxx\/detail\/$/);

  // Not in the grid, the count or the tag counts (it is VRChat + night),
  // and the old ?photo= does not open it (or anything) over the list.
  await page.goto("/?photo=unxxxxxxxx");
  const images = page.getByTestId("gallery-image");
  await expect(images).toHaveCount(6, { timeout: 10000 });
  await expect(page.getByTestId("overlay")).toHaveCount(0);
  await expect(page.getByTestId("result-count")).toHaveText("6 枚");
  await expect(chip(page, "VRChat")).toHaveText(/^VRChat4$/);
  await expect(chip(page, "night")).toHaveText(/^night2$/);
  for (const src of await images.evaluateAll((els) =>
    els.map((el) => el.getAttribute("src")),
  )) {
    expect(src).not.toContain("unlisted");
  }
});

test("visibility: a private photo is a 404 and in no list", async ({
  page,
}) => {
  const response = await page.goto("/photo/pvxxxxxxxx");
  expect(response?.status()).toBe(404);
  const detail = await page.goto("/photo/pvxxxxxxxx/detail/");
  expect(detail?.status()).toBe(404);

  await page.goto("/");
  await expect(page.getByTestId("gallery-image")).toHaveCount(6, {
    timeout: 10000,
  });
  await expect(chip(page, "secret")).toHaveCount(0);
});

test("old numeric photo URLs are not found", async ({ request }) => {
  // (Qwik City first adds the trailing slash, so ask with it.)
  const res = await request.get("/photo/1/", { maxRedirects: 0 });
  expect(res.status()).toBe(404);
  // /?imageId=N is just the top page now.
  const top = await request.get("/?imageId=2", { maxRedirects: 0 });
  expect(top.status()).toBe(200);
});

test("gallery: private tags and hidden metadata never show", async ({
  page,
  request,
}) => {
  const api = `http://127.0.0.1:${process.env.E2E_API_PORT || 5178}/api`;
  const list = await (await request.get(`${api}/media`)).json();
  expect(JSON.stringify(list)).not.toContain("draft");
  const vrchat2 = list.find((m: { id: string }) => m.id === "vrcxxxxxxb");
  expect(vrchat2).toMatchObject({
    timestamp: "2023-12-04T00:00:00+09:00",
    timestamp_precision: "date",
  });

  await page.goto("/");
  await expect(page.getByTestId("gallery-image")).toHaveCount(6, {
    timeout: 10000,
  });
  expect(await page.content()).not.toContain("draft");
  await expect(chip(page, "draft")).toHaveCount(0);
  // Only the date of vrcxxxxxxb is shown, on its own day.
  await expect(page.getByText("2023/12/04", { exact: true })).toHaveCount(1);
});

// reaxxxxxxb's file name is hidden (its metadata visibility in the
// fixture); the other photos' names are.
test("gallery: a photo whose file name is not public never shows it", async ({
  page,
  request,
}) => {
  const api = `http://127.0.0.1:${process.env.E2E_API_PORT || 5178}/api`;
  const one = await (await request.get(`${api}/media/reaxxxxxxb`)).json();
  expect(one.file).toBeNull();
  const list = await (await request.get(`${api}/media`)).json();
  expect(JSON.stringify(list)).not.toContain("real2");
  expect(list.find((m: { id: string }) => m.id === "reaxxxxxxa").file).toBe(
    "/mock/real1.png",
  );

  // The page itself (grid and the photo's own page) has no trace of it.
  await page.goto("/");
  await expect(page.getByTestId("gallery-image")).toHaveCount(6);
  expect(await page.content()).not.toContain("real2");
  await page.goto("/photo/reaxxxxxxb/detail/");
  await expect(page.getByTestId("photo-detail")).toBeVisible({
    timeout: 10000,
  });
  expect(await page.content()).not.toContain("real2");
  await openInOverlay(page, "reaxxxxxxb");
  expect(await page.content()).not.toContain("real2");
  await page.goto("/photo/reaxxxxxxb/");
  await expect(page.getByTestId("overlay")).toBeVisible({ timeout: 10000 });
  expect(await page.content()).not.toContain("real2");
});

/** Whether the overlay shows this photo (the URL changes a little before). */
const expectShown = (page: Page, id: string) =>
  expect(page.getByTestId("detail-link")).toHaveAttribute(
    "href",
    new RegExp(`^/photo/${id}/detail/`),
  );

test("gallery: pressing outside the photo as the next one comes up closes it", async ({
  page,
}) => {
  await page.goto("/photo/vrcxxxxxxc/?tag=VRChat");
  await expect(page.getByTestId("overlay")).toBeVisible({ timeout: 10000 });
  await page.mouse.move(5, 5);
  await page.mouse.down();
  await page.keyboard.press("ArrowRight");
  await expectShown(page, "vrcxxxxxxb");
  await page.mouse.up();
  await expect(page.getByTestId("overlay")).toHaveCount(0);
  await expect(page).toHaveURL(/\/\?tag=VRChat$/);
});

test("gallery: a click outside the photo closes it when its code arrives after the next photo", async ({
  page,
}) => {
  // Qwik loads a handler's code on its first event.
  const code = /\/photo-overlay\.tsx_.*_onClick_/;
  let release!: () => void;
  const released = new Promise<void>((r) => (release = r));
  await page.route(code, async (route) => {
    await released;
    await route.continue();
  });
  await page.goto("/photo/vrcxxxxxxc/?tag=VRChat");
  await expect(page.getByTestId("overlay")).toBeVisible({ timeout: 10000 });
  const asked = page.waitForRequest(code);
  await page.mouse.click(5, 5);
  await asked;
  await page.keyboard.press("ArrowRight");
  await expectShown(page, "vrcxxxxxxb");
  release();
  await expect(page.getByTestId("overlay")).toHaveCount(0);
  await expect(page).toHaveURL(/\/\?tag=VRChat$/);
});

test("gallery: the next photo starts at the top, not scrolled to the info", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto("/photo/vrcxxxxxxa/");
  const panel = page.getByTestId("info-panel");
  await expect(panel).toBeVisible({ timeout: 10000 });
  const scrollTop = () =>
    panel.evaluate((el) => (el.parentElement as HTMLElement).scrollTop);
  await panel.evaluate((el) => el.parentElement?.scrollTo(0, 9999));
  expect(await scrollTop()).toBeGreaterThan(0);
  await page.keyboard.press("ArrowRight");
  await expectShown(page, "reaxxxxxxa");
  await expect.poll(scrollTop).toBe(0);
});

test.describe("the filters on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("are one line that scrolls, showing the chosen tag", async ({
    page,
  }) => {
    await page.goto("/");
    const chips = page.getByTestId("tag-chip");
    await expect(chips.first()).toBeVisible({ timeout: 10000 });
    const tops = await chips.evaluateAll((els) => [
      ...new Set(els.map((el) => Math.round(el.getBoundingClientRect().top))),
    ]);
    expect(tops).toHaveLength(1);
    // The page itself does not scroll sideways.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);

    // The last tag, out of view at first, when a link chose it.
    const last = chips.last();
    await expect(last).not.toBeInViewport();
    const tag = await last.evaluate((el) => el.firstChild?.textContent?.trim());
    await page.goto(`/?tag=${encodeURIComponent(tag!)}`);
    const chosen = page.locator("[data-testid=tag-chip][aria-pressed=true]");
    await expect(chosen).toBeInViewport({ ratio: 1, timeout: 10000 });
  });
});

test("the site's places on a phone: a bar at the bottom", async ({ page }) => {
  const site = page.getByRole("navigation", { name: "サイト" });
  const footer = page.locator("footer");

  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto("/");
  await expect(page.getByTestId("gallery-image").first()).toBeVisible({
    timeout: 10000,
  });
  const bar = (await site.boundingBox())!;
  expect(bar.y + bar.height).toBe(600);
  // The end of the page is above it.
  await footer.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const end = (await footer.boundingBox())!;
  expect(end.y + end.height).toBeLessThanOrEqual(bar.y);
  // An open photo covers it.
  await page.getByTestId("gallery-image").first().click();
  await expect(page.getByTestId("overlay")).toBeVisible();
  expect(
    await site.evaluate((nav) => {
      const r = nav.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + 30);
      return nav.contains(top);
    }),
  ).toBe(false);
});

test.describe("the site's menu, with a mouse", () => {
  const parts = (page: Page) => ({
    button: page.getByRole("button", { name: "メニュー" }),
    menu: page.getByTestId("site-menu"),
  });

  test("opens on hover, over the page, and closes behind the pointer", async ({
    page,
  }) => {
    // (No photos here, whose loading would change the page's height.)
    await page.goto("/calendar/2023/");
    const { button, menu } = parts(page);
    const main = page.getByRole("main");
    const before = await main.boundingBox();
    await expect(menu).toBeHidden();

    await button.hover();
    await expect(menu).toBeVisible();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    expect(await main.boundingBox()).toEqual(before);
    // On its way down to a link, and resting there.
    const from = (await button.boundingBox())!;
    const link = menu.getByRole("link", { name: "地図" });
    const to = (await link.boundingBox())!;
    await page.mouse.move(from.x + 18, from.y + from.height + 3);
    await page.waitForTimeout(500);
    await expect(menu).toBeVisible();
    await page.mouse.move(to.x + 60, to.y + 20, { steps: 4 });
    await page.waitForTimeout(500);
    await expect(menu).toBeVisible();

    await page.mouse.move(900, 600);
    await expect(menu).toBeHidden();
  });

  test("a click keeps it open until a press elsewhere", async ({ page }) => {
    await page.goto("/");
    const { button, menu } = parts(page);
    await button.click();
    await expect(menu).toBeVisible();
    await page.mouse.move(900, 600);
    await page.waitForTimeout(500);
    await expect(menu).toBeVisible();
    await page.mouse.click(900, 10);
    await expect(menu).toBeHidden();
  });

  test("the keyboard opens it, and Esc goes back to the button", async ({
    page,
  }) => {
    await page.goto("/");
    const { button, menu } = parts(page);
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(menu).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(menu.getByRole("link", { name: "写真" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();
  });

  test("its button covers nothing, on any page", async ({ page }) => {
    for (const path of [
      "/",
      "/?date=2023-12-02",
      "/album/",
      "/album/abxxxxxxxa/",
      "/calendar/",
      "/calendar/2023/",
      "/map/",
      "/camera/",
      "/camera/virtuallens2/",
      "/photo/vrcxxxxxxa/detail/",
    ]) {
      await page.goto(path);
      for (const width of [640, 800, 900, 1100, 1240, 1280]) {
        await page.setViewportSize({ width, height: 700 });
        const covered = await parts(page).button.evaluate((button) => {
          const b = button.getBoundingClientRect();
          return [...document.querySelectorAll("main :is(a, button, h1, span)")]
            .filter((el) => {
              // The text itself: a title's box is as wide as the page.
              const range = document.createRange();
              range.selectNodeContents(el);
              return [...range.getClientRects()].some(
                (r) =>
                  r.width > 0 &&
                  r.left < b.right &&
                  r.right > b.left &&
                  r.top < b.bottom &&
                  r.bottom > b.top,
              );
            })
            .map((el) => el.textContent);
        });
        expect(covered, `${path} at ${width}px`).toEqual([]);
      }
    }
  });
});

test.describe("a tablet", () => {
  test.use({
    viewport: { width: 1024, height: 768 },
    isMobile: true,
    hasTouch: true,
  });

  test("has the site's places at the bottom: nothing can hover", async ({
    page,
  }) => {
    await page.goto("/");
    const bar = await page
      .getByRole("navigation", { name: "サイト" })
      .boundingBox();
    expect(bar).toMatchObject({ x: 0, width: 1024 });
    expect(bar!.y + bar!.height).toBe(768);
  });
});

test("the bar on a phone leaves while scrolling down, and is back on the way up", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto("/calendar/2023/");
  const site = page.getByRole("navigation", { name: "サイト" });
  // One at a time: a frame has one scroll event, whatever moved in it.
  const scroll = (y: number) =>
    page.evaluate(
      (to) =>
        new Promise<void>((done) => {
          addEventListener("scroll", () => requestAnimationFrame(() => done()), {
            once: true,
          });
          scrollTo(0, to);
        }),
      y,
    );
  await expect(site).toBeInViewport({ ratio: 1 });

  await scroll(150);
  await scroll(400);
  await expect(site).not.toBeInViewport();
  await scroll(360);
  await expect(site).toBeInViewport({ ratio: 1 });

  await scroll(500);
  await expect(site).not.toBeInViewport();
  // The keyboard reaches it all the same.
  await site.getByRole("link", { name: "写真" }).focus();
  await expect(site).toBeInViewport({ ratio: 1 });
  await site.getByRole("link", { name: "写真" }).blur();
  await expect(site).not.toBeInViewport();

  // There again at the end of the page, which has room for it.
  await scroll(10_000);
  await expect(site).toBeInViewport({ ratio: 1 });
});
