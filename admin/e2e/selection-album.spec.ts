import { expect, test, type Page } from "@playwright/test";
import { folderWith, tick } from "./files-helpers";

// Albums: made from the selection and edited on their own page, each change
// with 元に戻す. On photos uploaded into a folder of its own; the album it
// makes is deleted at the end.

const toast = (page: Page) => page.getByTestId("toast");
const undo = async (page: Page) => {
  await toast(page).getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByText("元に戻しました。")).toBeVisible();
};
const names = (page: Page) =>
  page
    .getByTestId("album-photo")
    .getByRole("checkbox")
    .evaluateAll((els) =>
      els.map((e) => e.getAttribute("aria-label")!.replace(" を選ぶ", "")),
    );

test("add to a new album, reorder, set the cover, take out and delete, with undo", async ({
  page,
}) => {
  const folder = `alb${test.info().repeatEachIndex}`;
  await folderWith(page, folder, ["a.png", "b.png", "c.png"]);
  for (const n of ["a.png", "b.png", "c.png"]) await tick(page, n).click();
  await page.getByRole("button", { name: "アルバム…" }).click();
  const picker = page.getByTestId("album-picker");
  // With no album yet, straight to the new one's title.
  await picker.getByRole("textbox").fill("E2E アルバム");
  await picker.getByRole("textbox").press("Enter");
  await expect(toast(page)).toContainText("E2E アルバム");
  await expect(picker).toHaveCount(0);

  await page.goto("/album/");
  const card = page
    .getByTestId("album-card")
    .filter({ hasText: "E2E アルバム" });
  await expect(card).toContainText("3 枚");
  await card.getByRole("link").click();
  await expect(page.getByTestId("album-photo")).toHaveCount(3);
  expect(await names(page)).toEqual(["a.png", "b.png", "c.png"]);

  // Its photos are private: the notice says so before it is saved.
  await expect(page.getByTestId("not-shown-notice")).toHaveCount(0);
  await page.getByRole("radio", { name: /^公開 / }).check();
  await expect(page.getByTestId("not-shown-notice")).toContainText(
    "非公開 3 枚",
  );
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(toast(page)).toContainText("保存しました。");
  await undo(page);
  await expect(page.getByRole("radio", { name: /^非公開/ })).toBeChecked();

  // The keys move a photo; several presses are saved as one move.
  await page.getByRole("button", { name: "c.png を並べ替え" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("button", { name: "c.png を並べ替え" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(toast(page)).toContainText("並べ替えました。");
  expect(await names(page)).toEqual(["c.png", "a.png", "b.png"]);
  await expect(page.getByLabel("並び順")).toHaveValue("manual");
  await undo(page);
  await expect(page.getByLabel("並び順")).toHaveValue("taken");
  await expect.poll(() => names(page)).toEqual(["a.png", "b.png", "c.png"]);

  // Dragging a tile does the same, and does not open the photo.
  // (Away from the screen's edges, where a drag scrolls the page.)
  await page
    .getByTestId("album-photos")
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  const first = (await page.getByTestId("album-photo").first().boundingBox())!;
  const third = (await page.getByTestId("album-photo").nth(2).boundingBox())!;
  await page.mouse.move(third.x + 40, third.y + 40);
  await page.mouse.down();
  await page.mouse.move(first.x + 30, first.y + 40, { steps: 8 });
  await page.mouse.up();
  await expect(toast(page)).toContainText("並べ替えました。");
  await expect.poll(() => names(page)).toEqual(["c.png", "a.png", "b.png"]);
  await page.reload();
  expect(await names(page)).toEqual(["c.png", "a.png", "b.png"]);

  await page.getByRole("checkbox", { name: "b.png を選ぶ" }).check();
  await page.getByRole("button", { name: "表紙にする" }).click();
  await expect(toast(page)).toContainText("表紙を変えました。");
  await expect(
    page.getByTestId("album-photo").filter({ hasText: "b.png" }),
  ).toContainText("表紙");

  await page.getByRole("checkbox", { name: "a.png を選ぶ" }).check();
  await page.getByRole("button", { name: "アルバムから外す" }).click();
  await expect(page.getByTestId("album-photo")).toHaveCount(2);
  await undo(page);
  await expect.poll(() => names(page)).toEqual(["c.png", "a.png", "b.png"]);

  // The photo's own page says which albums it is in.
  await page
    .getByTestId("album-photo")
    .filter({ hasText: "a.png" })
    .getByRole("link")
    .click();
  await expect(page.getByTestId("photo-albums")).toContainText("E2E アルバム");
  await page.goBack();

  await page.getByRole("button", { name: "アルバムを削除" }).click();
  await expect(
    page.getByRole("heading", { name: "アルバムがありません" }),
  ).toBeVisible();
  await undo(page);
  await expect.poll(() => names(page)).toEqual(["c.png", "a.png", "b.png"]);
  await page.getByRole("button", { name: "アルバムを削除" }).click();
  await expect(
    page.getByRole("heading", { name: "アルバムがありません" }),
  ).toBeVisible();
  // The photos stay.
  await page.goto(`/media/?view=files&dir=/mock/${folder}`);
  await expect(page.getByTestId("file-tile")).toHaveCount(3);
});

