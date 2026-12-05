import { test, expect } from "@playwright/test";

test("admin: dashboard renders", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "ダッシュボード", level: 1 }),
  ).toBeVisible();
});
