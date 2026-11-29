import { expect, test, type Page } from "@playwright/test";

// The edit page's tag box with its suggestion list open
// (components/tag-combobox.tsx): "r" offers both fixture tags, VRChat
// (public) and draft (private). Only the editor and the list are shot.
const shoot = async (page: Page, name: string) => {
  await page.goto("/media/1/");
  const editor = page.getByTestId("tag-editor");
  const box = editor.getByRole("combobox", { name: "タグを追加" });
  await box.scrollIntoViewIfNeeded();
  await box.fill("r");
  const list = page.getByRole("listbox", { name: "タグの候補" });
  await expect(list.getByRole("option")).toHaveCount(2);
  await box.press("ArrowDown");
  const a = (await editor.boundingBox())!;
  const b = (await list.boundingBox())!;
  const top = Math.min(a.y, b.y) - 8;
  await expect(page).toHaveScreenshot(name, {
    clip: {
      x: Math.max(0, a.x - 8),
      y: top,
      width: a.width + 16,
      height: Math.max(a.y + a.height, b.y + b.height) + 8 - top,
    },
  });
};

test.describe("desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("admin: tag suggestions", async ({ page }) => {
    await shoot(page, "admin-tag-suggestions.png");
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("admin: tag suggestions (phone)", async ({ page }) => {
    await shoot(page, "admin-tag-suggestions-phone.png");
  });
});
