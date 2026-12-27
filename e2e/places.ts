import type { Page } from "@playwright/test";

/** One of the site's places: in the menu with a mouse, else in the bar. */
export const goToPlace = async (page: Page, name: string) => {
  const menu = page.getByRole("button", { name: "メニュー" });
  if (await menu.isVisible()) await menu.hover();
  await page
    .getByRole("navigation", { name: "サイト" })
    .getByRole("link", { name, exact: true })
    .click();
};
