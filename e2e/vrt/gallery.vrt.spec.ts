import { test, expect, type Page } from "@playwright/test";

import { openInOverlay } from "../open-photo";
import { FULL_PAGE, imagesSettled } from "./images";

test.use({ viewport: { width: 1280, height: 800 } });

/**
 * The header illustration and the tiles have loaded (not lazy images
 * below the fold, which would never start), and the tiles have their
 * photos' shapes.
 */
const imagesLoaded = (page: Page) =>
  imagesSettled(page, "header img, [data-testid=gallery-image]");

test("home: no tag selected", async ({ page }) => {
  await page.goto("/");
  const images = page.getByTestId("gallery-image");
  await expect(images).toHaveCount(6, { timeout: 10000 });
  await imagesLoaded(page);
  await expect(page).toHaveScreenshot("home-all.png", { ...FULL_PAGE });
});

test("home: two tags selected (OR)", async ({ page }) => {
  // Two tags so the AND/OR switch and the clear button are visible.
  await page.goto("/?tag=Real&tag=night&mode=or");
  await expect(page.getByTestId("gallery-image")).toHaveCount(3, {
    timeout: 10000,
  });
  await imagesLoaded(page);
  await expect(page).toHaveScreenshot("home-tags-or.png", { ...FULL_PAGE });
});

// The gallery filtered by a camera and a tag, then the camera list open
// (its pictures loaded) over the grid: the top of the page.
for (const [label, viewport, suffix] of [
  ["desktop", { width: 1280, height: 800 }, ""],
  ["phone", { width: 390, height: 844 }, "-phone"],
] as const) {
  test.describe(`camera filter (${label})`, () => {
    test.use({ viewport });

    test("a camera and a tag chosen", async ({ page }) => {
      await page.goto("/?camera=virtuallens2&tag=VRChat");
      await expect(page.getByTestId("gallery-image")).toHaveCount(2, {
        timeout: 10000,
      });
      await imagesLoaded(page);
      await expect(page).toHaveScreenshot(`home-camera-tag${suffix}.png`);
    });

    test("the camera list open", async ({ page }) => {
      await page.goto("/?camera=virtuallens2");
      await expect(page.getByTestId("gallery-image")).toHaveCount(2, {
        timeout: 10000,
      });
      await page.getByTestId("camera-filter-button").click();
      const list = page.getByRole("listbox", { name: "カメラ" });
      await expect(list.locator("img")).toHaveCount(2);
      await imagesSettled(
        page,
        "header img, [data-testid=gallery-image], [role=listbox] img",
      );
      await expect(page).toHaveScreenshot(`home-camera-list${suffix}.png`);
    });
  });
}

// The overlay of vrcxxxxxxa (every piece of metadata public), with the
// full-size image loaded and the info panel settled.
const openPhoto = async (page: Page, id = "vrcxxxxxxa") => {
  await openInOverlay(page, id);
  const overlay = page.getByTestId("overlay");
  await expect(overlay).toBeVisible({ timeout: 10000 });
  // The grid shows through the backdrop.
  await imagesLoaded(page);
  // Wait until the full-size image (stacked over the thumbnail) has loaded.
  await expect
    .poll(() =>
      overlay
        .getByTestId("overlay-image")
        .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(overlay.getByTestId("overlay-progress")).toHaveClass(
    /opacity-0/,
  );
};

// The panel slides; wait for it to stop.
const settled = (page: Page) =>
  page.waitForFunction(
    () =>
      document.querySelector('[data-testid="info-panel"]')?.getAnimations()
        .length === 0,
  );

// vrcxxxxxxa's detail page, opened from the VRChat list (so it has a previous
// photo and no next one), with the full-size image loaded.
const openDetail = async (page: Page) => {
  await page.goto("/photo/vrcxxxxxxa/detail/?tag=VRChat");
  const detail = page.getByTestId("photo-detail");
  await expect(detail).toBeVisible({ timeout: 10000 });
  await expect
    .poll(() =>
      detail
        .getByTestId("overlay-image")
        .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(detail.getByTestId("overlay-progress")).toHaveClass(/opacity-0/);
};

test("photo page", async ({ page }) => {
  await openDetail(page);
  await expect(page).toHaveScreenshot("photo-page.png", { ...FULL_PAGE });
});

// The info under the photo, in one row.
test("photo overlay", async ({ page }) => {
  await openPhoto(page);
  await settled(page);
  await expect(page).toHaveScreenshot("photo-1.png");
});

// reaxxxxxxa (3:4): its film tag's fields under the tag.
test("photo overlay: a tag's fields", async ({ page }) => {
  await openPhoto(page, "reaxxxxxxa");
  await expect(page.getByTestId("info-tag-fields")).toBeVisible();
  await settled(page);
  await expect(page).toHaveScreenshot("photo-real1-tag-fields.png");
});

// The fixture's video (vdxxxxxxxa): its player before play (a grey poster
// without the image Worker), and 長さ in the list.
test("video page", async ({ page }) => {
  await page.goto("/photo/vdxxxxxxxa/detail/");
  const detail = page.getByTestId("photo-detail");
  await expect(detail).toBeVisible({ timeout: 10000 });
  await expect(detail.getByTestId("video-player")).toBeVisible();
  await expect(detail.getByTestId("info-duration")).toBeVisible();
  // The page's height settles once its parts below the player are in.
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const before = document.documentElement.scrollHeight;
        await new Promise((r) => setTimeout(r, 300));
        return document.documentElement.scrollHeight === before;
      }),
    )
    .toBe(true);
  // The player's own controls (and a spinner Chromium may show while it
  // settles) are the browser's: masked, its box and the page around it
  // compared.
  await expect(page).toHaveScreenshot("video-page.png", {
    ...FULL_PAGE,
    mask: [page.getByTestId("video-player")],
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("photo page", async ({ page }) => {
    await openDetail(page);
    await expect(page).toHaveScreenshot("photo-page-phone.png", {
      ...FULL_PAGE,
    });
  });

  test("photo overlay", async ({ page }) => {
    await openPhoto(page);
    await settled(page);
    await expect(page).toHaveScreenshot("photo-1-phone.png");
  });

  test("photo overlay: a tag's fields", async ({ page }) => {
    await openPhoto(page, "reaxxxxxxa");
    await expect(page.getByTestId("info-tag-fields")).toBeVisible();
    await settled(page);
    await expect(page).toHaveScreenshot("photo-real1-tag-fields-phone.png");
  });
});
