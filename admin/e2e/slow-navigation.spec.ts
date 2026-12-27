import { expect, test, type Page, type Request } from "@playwright/test";
import { folderWith, newFolder, tile } from "./files-helpers";

// Leaving a page while another is still loading, as on a slow connection:
// the page on screen, its URL and where its actions go must agree
// (patches/@builder.io__qwik-city.patch). The answers are held back until
// the spec lets them go.

/** Data of an edit page (not an action's answer). */
const PHOTO_DATA = /\/media\/\d+\/q-data\.json(?!.*qaction=)/;

const editHeading = (page: Page) =>
  page.getByRole("heading", { name: /^#\d+ を編集$/ });

/** Keeps the answers to `url` back; `release` lets them go. */
const hold = async (page: Page, url: RegExp) => {
  let release = () => {};
  const released = new Promise<void>((r) => (release = r));
  await page.route(url, async (route) => {
    await released;
    await route.continue();
  });
  return release;
};

/** An answer that has arrived is on screen, or dropped, by now. */
const settled = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );

/** From the root folder into /mock, inside the app (nothing changes it). */
const openMock = async (page: Page) => {
  await page.goto("/media/?view=files&dir=/");
  await tile(page, "mock").click();
  await expect(page).toHaveURL(/dir=\/mock$/);
  await expect(page.getByTestId("drop-zone")).toHaveAttribute(
    "data-dir",
    "/mock",
  );
};

/** A folder of its own with two photos, the first one's edit page open. */
const openFirstOfTwo = async (page: Page, folder: string) => {
  await folderWith(page, folder, ["a.png", "b.png"]);
  await page.reload();
  await tile(page, "a.png").click();
  await expect(editHeading(page)).toBeVisible();
  const link = page.getByRole("link", { name: /^(次へ ›|‹ 前へ)$/ });
  const other = new URL(
    (await link.getAttribute("href"))!,
    page.url(),
  ).pathname;
  return { shown: new URL(page.url()).pathname, other, link };
};

/** 右に回転, and the page its request went to. */
const turn = async (page: Page) => {
  const sent = page.waitForRequest(
    (r: Request) => r.method() === "POST" && r.url().includes("qaction="),
  );
  await page
    .getByRole("group", { name: "写真の向き" })
    .getByRole("button", { name: "右に回転" })
    .click();
  return new URL((await sent).url()).pathname.replace("q-data.json", "");
};

test("Back while a photo is loading: its late answer does not come up under another URL", async ({
  page,
}) => {
  await openMock(page);
  // Once before, so the edit page's code is there: its answer alone is late.
  await tile(page, "real1.png").click();
  await expect(editHeading(page)).toBeVisible();
  await page.goBack();
  await expect(tile(page, "real1.png")).toBeVisible();
  const release = await hold(page, PHOTO_DATA);
  const asked = page.waitForRequest(PHOTO_DATA);
  await tile(page, "real1.png").dblclick();
  await asked;
  // The folder is still on screen, and so is its URL.
  await expect(page).toHaveURL(/dir=\/mock$/);
  await page.goBack();
  await expect(page.getByTestId("drop-zone")).toHaveAttribute("data-dir", "/");
  await expect(page).toHaveURL(/dir=\/$/);

  const answered = page.waitForResponse(PHOTO_DATA);
  release();
  await (await answered).finished();
  await settled(page);
  await expect(editHeading(page)).toHaveCount(0);
  await expect(page.getByTestId("drop-zone")).toHaveAttribute("data-dir", "/");
  await expect(page).toHaveURL(/dir=\/$/);
});

test("a photo pressed again while it loads is one step back", async ({
  page,
}) => {
  await openMock(page);
  const release = await hold(page, PHOTO_DATA);
  const asked = page.waitForRequest(PHOTO_DATA);
  await tile(page, "real1.png").click();
  await asked;
  await tile(page, "real1.png").click();
  release();
  await expect(editHeading(page)).toBeVisible();
  await expect(page).toHaveURL(/\/media\/\d+\//);

  await page.goBack();
  await expect(tile(page, "real1.png")).toBeVisible();
  await expect(page).toHaveURL(/dir=\/mock$/);
});

test("an action while the next photo loads goes to the photo on screen", async ({
  page,
}) => {
  const { shown, other, link } = await openFirstOfTwo(page, "slow-act");
  const release = await hold(page, PHOTO_DATA);
  const asked = page.waitForRequest(PHOTO_DATA);
  await link.click();
  await asked;
  expect(await turn(page)).toBe(shown);

  // The photo asked for still comes up, under its URL.
  release();
  await expect(editHeading(page)).toHaveText(
    `#${other.split("/")[2]} を編集`,
  );
  expect(new URL(page.url()).pathname).toBe(other);
});

test("an action while a photo loads shows on the folder, which stays if the photo fails", async ({
  page,
}) => {
  await folderWith(page, "slow-stay", ["a.png"]);
  await page.reload();
  let fail = () => {};
  const failing = new Promise<void>((r) => (fail = r));
  await page.route(PHOTO_DATA, async (route) => {
    await failing;
    await route.abort();
  });
  const asked = page.waitForRequest(PHOTO_DATA);
  const failed = page.waitForEvent("requestfailed", (r) =>
    PHOTO_DATA.test(r.url()),
  );
  await tile(page, "a.png").click();
  await asked;
  await newFolder(page, "/mock/slow-stay", "sub", { open: false });
  await expect(tile(page, "sub")).toBeVisible();

  fail();
  await failed;
  await settled(page);
  await expect(tile(page, "sub")).toBeVisible();
  await expect(page).toHaveURL(/dir=\/mock\/slow-stay$/);
});

test("an action after the next photo failed to load goes to the photo on screen", async ({
  page,
}) => {
  const { shown, other, link } = await openFirstOfTwo(page, "slow-fail");
  await page.route(PHOTO_DATA, (route) => route.abort());
  const failed = page.waitForEvent("requestfailed", (r) =>
    PHOTO_DATA.test(r.url()),
  );
  await link.click();
  await failed;
  expect(await turn(page)).toBe(shown);
  await expect(page.getByText("右に回転しました。")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(shown);

  // Online again: the same link works.
  await page.unroute(PHOTO_DATA);
  await link.click();
  await expect(editHeading(page)).toHaveText(
    `#${other.split("/")[2]} を編集`,
  );
  expect(new URL(page.url()).pathname).toBe(other);
});
