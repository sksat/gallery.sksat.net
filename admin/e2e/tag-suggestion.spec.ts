import { expect, test, type Locator, type Page } from "@playwright/test";
import { tick } from "./files-helpers";
import { tagChip, tagsField } from "./tag-editor-helpers";

// The tag boxes' suggestion list (components/tag-combobox.tsx): the site's
// tags that look like what is typed, picked with the keyboard or a tap.
// Fixture tags: VRChat (public, on photo 2) and draft (private). Nothing
// here is saved.

const box = (page: Page) =>
  page.getByTestId("tag-editor").getByRole("combobox", { name: "タグを追加" });
const list = (scope: Page | Locator) =>
  scope.getByRole("listbox", { name: "タグの候補" });

test.describe("edit page", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("a similar spelling is offered, and Enter takes the site's", async ({
    page,
  }) => {
    await page.goto("/media/1/");
    await box(page).fill("ｖｒ ｃｈａｔ");
    await expect(list(page)).toBeVisible();
    await expect(box(page)).toHaveAttribute("aria-expanded", "true");
    const option = list(page).getByRole("option", { name: "VRChat" });
    await expect(option).toHaveAttribute("aria-selected", "true");
    await expect(box(page)).toHaveAttribute(
      "aria-activedescendant",
      (await option.getAttribute("id"))!,
    );
    await box(page).press("Enter");
    await expect(tagChip(page, "VRChat")).toBeVisible();
    await expect(box(page)).toHaveValue("");
    await expect(list(page)).toBeHidden();
    await expect(tagsField(page)).toHaveValue("VRChat");

    // Already on the photo: not offered again.
    await box(page).fill("vrchat");
    await expect(list(page)).toBeHidden();
  });

  test("↑↓ move, Enter takes, Esc keeps what is typed", async ({ page }) => {
    await page.goto("/media/1/");
    // A typo: offered, but not taken unless marked.
    await box(page).fill("drfat");
    const draft = list(page).getByRole("option", { name: /^draft/ });
    await expect(draft).toBeVisible();
    await expect(draft).toContainText("非公開タグ");
    await expect(draft).toHaveAttribute("aria-selected", "false");
    await box(page).press("ArrowDown");
    await expect(draft).toHaveAttribute("aria-selected", "true");
    await box(page).press("ArrowUp");
    await expect(draft).toHaveAttribute("aria-selected", "true");
    await box(page).press("Enter");
    await expect(tagChip(page, "draft")).toBeVisible();

    // Typed as a new tag on purpose: Esc closes the list, Enter adds it.
    await box(page).fill("VR Chat");
    await expect(list(page)).toBeVisible();
    await box(page).press("Escape");
    await expect(list(page)).toBeHidden();
    await expect(box(page)).toHaveAttribute("aria-expanded", "false");
    await box(page).press("Enter");
    await expect(tagChip(page, "VR Chat")).toBeVisible();
    await expect(tagChip(page, "VRChat")).toHaveCount(0);

    // ↓ opens it again after Esc, marking the first; Tab takes it.
    await box(page).fill("vrchatt");
    const vrchat = list(page).getByRole("option", { name: "VRChat" });
    await expect(vrchat).toBeVisible();
    await box(page).press("Escape");
    await expect(list(page)).toBeHidden();
    await box(page).press("ArrowDown");
    await expect(vrchat).toHaveAttribute("aria-selected", "true");
    await box(page).press("Tab");
    await expect(tagChip(page, "VRChat")).toBeVisible();
    await expect(tagsField(page)).toHaveValue("draft, VR Chat, VRChat");
  });

  test("Tab right after typing takes the one marked", async ({ page }) => {
    await page.goto("/media/1/");
    await box(page).fill("vrchat");
    await box(page).press("Tab");
    await expect(tagChip(page, "VRChat")).toBeVisible();
    await expect(tagsField(page)).toHaveValue("VRChat");
  });

  test("a click takes one and keeps the focus in the box", async ({ page }) => {
    await page.goto("/media/1/");
    await box(page).fill("ra");
    await list(page)
      .getByRole("option", { name: /^draft/ })
      .click();
    await expect(tagChip(page, "draft")).toBeVisible();
    await expect(box(page)).toBeFocused();
    // Leaving the box closes it.
    await box(page).fill("vr");
    await expect(list(page)).toBeVisible();
    await page.getByRole("heading", { name: "Edit #1" }).click();
    await expect(list(page)).toBeHidden();
  });
});

test.describe("phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("a tap takes one, with the keyboard kept up", async ({ page }) => {
    await page.goto("/media/1/");
    await box(page).tap();
    await box(page).fill("DR");
    const option = list(page).getByRole("option", { name: /^draft/ });
    const size = await option.boundingBox();
    expect(size!.height).toBeGreaterThanOrEqual(40);
    expect(await option.evaluate((el) => getComputedStyle(el).fontSize)).toBe(
      "16px",
    );
    await option.tap();
    await expect(tagChip(page, "draft")).toBeVisible();
    await expect(box(page)).toBeFocused();
  });
});

test.describe("batch dialog", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("for a folder: offered, and Esc closes only the list", async ({
    page,
  }) => {
    await page.goto("/media/?view=files&dir=/");
    await tick(page, "mock").click();
    await page
      .getByTestId("selection-bar")
      .getByRole("button", { name: "情報…" })
      .click();
    await page
      .getByRole("menu", { name: "情報" })
      .getByRole("menuitem", { name: "タグと撮影データ…" })
      .click();
    const sheet = page.getByRole("dialog", { name: /タグと撮影データ/ });
    await expect(sheet.getByText("読み込み中…")).toHaveCount(0);
    const input = sheet.getByRole("combobox", { name: "タグを追加" });
    await input.fill("DRAFT");
    const option = list(sheet).getByRole("option", { name: /^draft/ });
    await expect(option).toHaveAttribute("aria-selected", "true");
    await input.press("Escape");
    await expect(list(sheet)).toBeHidden();
    await expect(sheet).toBeVisible();
    await input.press("ArrowDown");
    await input.press("Enter");
    await expect(
      sheet.getByRole("checkbox", { name: /^draft(?!を公開)/ }),
    ).toHaveAttribute("aria-checked", "true");
    await expect(input).toHaveValue("");

    // Esc right after typing, too, closes only the list.
    await input.fill("vr");
    await input.press("Escape");
    await expect(list(sheet)).toBeHidden();
    await expect(sheet).toBeVisible();
    // With nothing to offer, Esc is the dialog's.
    await input.fill("zzzz");
    await input.press("Escape");
    await expect(sheet).toBeHidden();
  });
});

test.describe("camera page", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("Enter puts on the site's spelling, once", async ({ page }) => {
    await page.goto("/camera/2/");
    const input = page.getByRole("combobox", { name: "タグを付ける" });
    const row = page.getByTestId("camera-tag").filter({ hasText: "draft" });
    try {
      await input.fill("ＤＲＡＦＴ");
      await expect(
        list(page).getByRole("option", { name: /^draft/ }),
      ).toHaveAttribute("aria-selected", "true");
      await input.press("Enter");
      await expect(page.getByText("『draft』を付けました。")).toBeVisible();
      await expect(row).toHaveCount(1);
      await expect(input).toHaveValue("");
      // On the camera now: not offered again.
      await input.fill("draft");
      await expect(list(page)).toBeHidden();
    } finally {
      await page.goto("/camera/2/");
      if ((await row.count()) > 0) {
        await row.getByRole("button", { name: "draftを外す" }).click();
        await expect(row).toHaveCount(0);
      }
    }
  });
});
