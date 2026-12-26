import { test, expect, type Page } from "@playwright/test";

// Albums: /album/ and /album/<id>/. Test data: the albums at the end of
// e2e/fixture.sql.

const TRIP = "abxxxxxxxa";
const WORLDS = "abxxxxxxxb";
const UNLISTED = "abxxxxxxxc";
const PRIVATE = "abxxxxxxxd";
const UNLISTED_PHOTO = "unxxxxxxxx";

const shownIds = (page: Page) =>
  page
    .getByTestId("gallery-tile")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-photo-id")));

const openTile = async (page: Page, index: number) => {
  await page.getByTestId("gallery-image").nth(index).dispatchEvent("click");
  await expect(page.getByTestId("overlay")).toBeVisible();
};

test.describe("public albums", () => {
  test("the list leads to an album, with its photos in its order", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "アルバム" }).click();
    await expect(page).toHaveURL(/\/album\/$/);
    const cards = page.getByTestId("album-card");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText("ワールドめぐり");
    await expect(cards.nth(1)).toContainText("2023年12月1日〜3日");
    await expect(cards.nth(1)).toContainText("3 枚");

    await cards.nth(1).getByRole("link").click();
    await expect(page.getByTestId("album-title")).toHaveText("2023-12 旅行");
    await expect(page.getByTestId("album-description")).toContainText(
      "フィルムでも撮りました。",
    );
    // Oldest first, without the unlisted and the private photo in it.
    expect(await shownIds(page)).toEqual([
      "reaxxxxxxa",
      "vrcxxxxxxa",
      "reaxxxxxxb",
    ]);

    await page.goto(`/album/${WORLDS}/`);
    expect(await shownIds(page)).toEqual([
      "vrcxxxxxxb",
      "vrcxxxxxxa",
      "vrcxxxxxxc",
    ]);
  });

  test("a photo opens within the album, and Back, a reload and the detail page keep it", async ({
    page,
  }) => {
    await page.goto(`/album/${TRIP}/`);
    await openTile(page, 0);
    await expect(page).toHaveURL(`/photo/reaxxxxxxa/?album=${TRIP}`);
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(`/photo/vrcxxxxxxa/?album=${TRIP}`);

    await page.reload();
    await expect(page.getByTestId("overlay")).toBeVisible();
    await expect(page.getByTestId("album-title")).toHaveText("2023-12 旅行");
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(`/photo/reaxxxxxxb/?album=${TRIP}`);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(`/album/${TRIP}/`);
    await expect(page.getByTestId("overlay")).toHaveCount(0);

    await page.goto(`/photo/vrcxxxxxxa/detail/?album=${TRIP}`);
    await expect(page.getByTestId("back-link")).toContainText("2023-12 旅行");
    await expect(page.getByTestId("back-link")).toHaveAttribute(
      "href",
      `/album/${TRIP}/`,
    );
    await expect(page.getByTestId("next-link")).toHaveAttribute(
      "href",
      `/photo/reaxxxxxxb/detail/?album=${TRIP}`,
    );
  });

  test("has the gallery's tag filter", async ({ page }) => {
    await page.goto(`/album/${TRIP}/`);
    await page.getByTestId("tag-chip").filter({ hasText: "film" }).click();
    await expect(page).toHaveURL(`/album/${TRIP}/?tag=film`);
    await expect(page.getByTestId("result-count")).toHaveText("1 枚");
    await openTile(page, 0);
    await expect(page).toHaveURL(`/photo/reaxxxxxxa/?album=${TRIP}&tag=film`);
  });

  test("a link to the tag it replaced leads to it", async ({ page }) => {
    const tag = encodeURIComponent("2023-12 旅行");
    await page.goto(`/?tag=${tag}&tag=film&sort=old`);
    await expect(page).toHaveURL(`/album/${TRIP}/?tag=film`);
    await expect(page.getByTestId("result-count")).toHaveText("1 枚");
    await page.goto(`/photo/reaxxxxxxa/?tag=${tag}`);
    await expect(page).toHaveURL(`/photo/reaxxxxxxa/?album=${TRIP}`);
  });
});

test.describe("an unlisted album", () => {
  // (Its Cache-Control cannot be seen here: the dev server sets its own.)
  test("shows its unlisted photos, and is kept out of search", async ({
    page,
  }) => {
    const res = await page.goto(`/album/${UNLISTED}/`);
    expect(res?.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex",
    );
    expect(await shownIds(page)).toEqual([
      "reaxxxxxxb",
      "vrcxxxxxxc",
      UNLISTED_PHOTO,
    ]);
  });

  test("steps within it without naming it in any photo's URL", async ({
    page,
  }) => {
    await page.goto(`/album/${UNLISTED}/`);
    await openTile(page, 1);
    await expect(page).toHaveURL("/photo/vrcxxxxxxc/");
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(`/photo/${UNLISTED_PHOTO}/`);
    await expect(page.getByTestId("detail-link")).toHaveAttribute(
      "href",
      `/photo/${UNLISTED_PHOTO}/detail/`,
    );

    // The next page is told nothing.
    const sent = page.waitForRequest((r) => r.url().includes("/detail/"));
    await page.getByTestId("detail-link").click();
    expect((await (await sent).allHeaders()).referer).toBeUndefined();
    expect(await page.content()).not.toContain(UNLISTED);
    await expect(page.getByTestId("prev-link")).toHaveCount(0);

    // Back twice is the album again.
    await page.goBack();
    await expect(page).toHaveURL(`/photo/${UNLISTED_PHOTO}/`);
    await page.goBack();
    await expect(page).toHaveURL(`/album/${UNLISTED}/`);
    await expect(page.getByTestId("album-title")).toHaveText(
      "友だちに見せる写真",
    );
    await expect(page.getByTestId("gallery-tile")).toHaveCount(3);
  });

  test("comes back after a reload of a photo open over it", async ({
    page,
  }) => {
    await page.goto(`/album/${UNLISTED}/`);
    await openTile(page, 2);
    await page.reload();
    await expect(page.getByTestId("overlay")).toBeVisible();
    // The photo's own page: the album is not known here.
    await expect(page.getByTestId("album-title")).toHaveCount(0);
    await page.goBack();
    await expect(page.getByTestId("album-title")).toHaveText(
      "友だちに見せる写真",
    );
  });

  test("is named nowhere else", async ({ page }) => {
    for (const path of [
      "/",
      "/album/",
      `/album/${TRIP}/`,
      "/calendar/2023/",
      "/map/",
      "/camera/virtuallens2/",
      `/photo/${UNLISTED_PHOTO}/`,
      `/photo/${UNLISTED_PHOTO}/detail/`,
      "/photo/vrcxxxxxxc/",
      // Even asked for it.
      `/photo/${UNLISTED_PHOTO}/?album=${UNLISTED}`,
      `/photo/vrcxxxxxxc/detail/?album=${UNLISTED}`,
    ]) {
      const body = await (await page.request.get(path)).text();
      expect(body, path).not.toContain("友だちに見せる写真");
      if (!path.includes("?")) expect(body, path).not.toContain(UNLISTED);
      if (!path.includes(UNLISTED_PHOTO))
        expect(body, path).not.toContain(UNLISTED_PHOTO);
    }
  });
});

test("a private, an empty and an unknown album are the same 404", async ({
  page,
}) => {
  const answers = [];
  for (const id of [PRIVATE, "abxxxxxxxz", "nope"]) {
    const res = await page.request.get(`/album/${id}/`);
    answers.push([
      res.status(),
      res.headers()["cache-control"],
      (await res.text()).replaceAll(id, "ID"),
    ]);
  }
  expect(answers[0][0]).toBe(404);
  expect(answers[1]).toEqual(answers[0]);
  expect(answers[2]).toEqual(answers[0]);
});
