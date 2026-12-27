import { test, expect, type Page } from "@playwright/test";

// The slideshow plays the photos the page lists: all of them, a tag's or a
// platform's, or an album's (e2e/fixture.sql).

const TRIP = "abxxxxxxxa";

/** The one that shows: an album has one for phones and one for wider screens. */
const button = (page: Page) =>
  page.getByRole("button", { name: "スライドショー" });

const start = async (page: Page) => {
  await button(page).click();
  await expect(page.getByTestId("slideshow")).toBeVisible();
  await expect(page.getByTestId("slideshow-slide")).toHaveCount(1);
};

/** The photo on top. */
const top = (page: Page) => page.getByTestId("slideshow-slide").last();

/** The next `n` photos, the one on top first (page.clock is installed). */
const play = async (page: Page, n: number) => {
  const ids = [await top(page).getAttribute("data-photo-id")];
  while (ids.length < n) {
    const last = ids[ids.length - 1];
    await expect(async () => {
      await page.clock.runFor(3_000);
      expect(await top(page).getAttribute("data-photo-id")).not.toBe(last);
    }).toPass();
    ids.push(await top(page).getAttribute("data-photo-id"));
  }
  return ids;
};

test("an album plays in its order, round and round", async ({ page }) => {
  await page.clock.install();
  await page.goto(`/album/${TRIP}/`);
  await start(page);
  expect(await play(page, 5)).toEqual([
    "reaxxxxxxa",
    "vrcxxxxxxa",
    "reaxxxxxxb",
    "reaxxxxxxa",
    "vrcxxxxxxa",
  ]);
  // The photos gone by do not pile up.
  await expect(page.getByTestId("slideshow-slide")).toHaveCount(3);
});

test("the photos listed play in the order of the list", async ({ page }) => {
  await page.clock.install();
  // Only the chosen platform's, the oldest first.
  await page.goto("/?tag=VRChat&sort=old");
  const listed = await page
    .getByTestId("gallery-tile")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-photo-id")));
  await start(page);
  const played = await play(page, listed.length);
  expect(played).toEqual(listed);
});

test("a camera's page plays the photos taken with it", async ({ page }) => {
  await page.clock.install();
  await page.goto("/camera/virtuallens2/");
  const listed = await page
    .getByTestId("gallery-tile")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-photo-id")));
  expect(listed).toHaveLength(2);
  await start(page);
  expect(await play(page, 2)).toEqual(listed);
  await page.getByTestId("slideshow").click();
  await expect(page.getByTestId("overlay")).toBeVisible();
});

test("it covers the screen, and a photo that does not load is passed over", async ({
  page,
}) => {
  await page.clock.install();
  await page.route("**/mock/vrchat1.png", (route) => route.abort());
  await page.goto(`/album/${TRIP}/`);
  await start(page);
  expect(await page.evaluate(() => document.fullscreenElement?.tagName)).toBe(
    "HTML",
  );
  expect(await play(page, 3)).toEqual([
    "reaxxxxxxa",
    "reaxxxxxxb",
    "reaxxxxxxa",
  ]);
});

test("a photo stays still while it shows", async ({ page }) => {
  await page.goto(`/album/${TRIP}/`);
  await start(page);
  const box = () => top(page).locator("img").last().boundingBox();
  const first = await box();
  await page.waitForTimeout(1_000);
  expect(await box()).toEqual(first);
});

test("the arrow keys step, both ways and around", async ({ page }) => {
  await page.goto(`/album/${TRIP}/`);
  await start(page);
  for (const [key, id] of [
    ["ArrowRight", "vrcxxxxxxa"],
    ["ArrowLeft", "reaxxxxxxa"],
    ["ArrowLeft", "reaxxxxxxb"],
    ["ArrowRight", "reaxxxxxxa"],
  ]) {
    await page.keyboard.press(key);
    await expect(top(page)).toHaveAttribute("data-photo-id", id);
  }
});

test("a step asked for while the next photo loads is taken from the one shown", async ({
  page,
}) => {
  await page.goto(`/album/${TRIP}/`);
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  // The second photo: slow.
  await page.route("**/mock/vrchat1.png", async (route) => {
    await held;
    await route.continue();
  });
  await start(page);
  // Every photo that is shown.
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver((changes) => {
      for (const c of changes)
        for (const node of c.addedNodes)
          if (node instanceof HTMLElement && node.dataset.photoId)
            seen.push(node.dataset.photoId);
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  release();
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxb");
  expect(
    await page.evaluate(() => (window as unknown as { seen: string[] }).seen),
  ).toEqual(["reaxxxxxxb"]);
});

test("a photo that never finishes loading does not hold up the steps", async ({
  page,
}) => {
  await page.goto(`/album/${TRIP}/`);
  // The second photo: no answer.
  await page.route("**/mock/vrchat1.png", () => new Promise(() => {}));
  await start(page);
  // The first asks for it, the second passes it over. Then back the same way.
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(300);
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxa");
  await page.keyboard.press("ArrowRight");
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxb");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(300);
  await page.keyboard.press("ArrowLeft");
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxa");
  // And the other way round, to the last.
  await page.keyboard.press("ArrowLeft");
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxb");
});

test("a photo that never finishes loading is passed over in the end", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto(`/album/${TRIP}/`);
  await page.route("**/mock/vrchat1.png", () => new Promise(() => {}));
  await start(page);
  await page.clock.runFor(20_000);
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxa");
  await page.clock.runFor(12_000);
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxb");
});

test("no photo's turn passes while the page is hidden", async ({ page }) => {
  await page.clock.install();
  await page.goto(`/album/${TRIP}/`);
  await start(page);
  const hide = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: hidden,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await page.clock.runFor(7_000);
  await hide(true);
  await page.clock.runFor(60_000);
  await hide(false);
  await page.clock.runFor(7_000);
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxa");
  await page.clock.runFor(4_000);
  await expect(top(page)).toHaveAttribute("data-photo-id", "vrcxxxxxxa");
});

test("Esc and the close button end it, back on the button that started it", async ({
  page,
}) => {
  await page.goto("/");
  for (const end of [
    () => page.keyboard.press("Escape"),
    () => page.getByRole("button", { name: "閉じる" }).click(),
    // With the keyboard alone: the close button is the one control.
    async () => {
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
    },
  ]) {
    await start(page);
    await end();
    await expect(page.getByTestId("slideshow")).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => document.fullscreenElement))
      .toBeNull();
    await expect(button(page)).toBeFocused();
    // Not started again by the key on its button.
    await page.waitForTimeout(300);
    await expect(page.getByTestId("slideshow")).toHaveCount(0);
    await expect(page).toHaveURL("/");
  }
});

test("closed before the screen is full, it does not stay full", async ({
  page,
}) => {
  await page.goto(`/album/${TRIP}/`);
  // Slow to get there.
  await page.evaluate(() => {
    const el = document.documentElement;
    const real = el.requestFullscreen.bind(el);
    el.requestFullscreen = async () => {
      await new Promise((done) => setTimeout(done, 1000));
      await real();
      document.body.dataset.full = "was";
    };
  });
  await start(page);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("slideshow")).toHaveCount(0);
  await expect(page.locator("body")).toHaveAttribute("data-full", "was");
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement === null))
    .toBe(true);
});

test("other keys and the wheel do nothing", async ({ page }) => {
  await page.goto("/");
  await start(page);
  const y = await page.evaluate(() => scrollY);
  for (const key of [" ", "Enter", "PageDown", "a"])
    await page.keyboard.press(key);
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(300);
  await expect(page.getByTestId("slideshow")).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(y);
});

test("a press opens the photo shown, over the list it was played from", async ({
  page,
}) => {
  await page.goto(`/album/${TRIP}/`);
  await start(page);
  await page.keyboard.press("ArrowRight");
  await expect(top(page)).toHaveAttribute("data-photo-id", "vrcxxxxxxa");
  await page.getByTestId("slideshow").click({ position: { x: 200, y: 400 } });
  await expect(page.getByTestId("slideshow")).toHaveCount(0);
  await expect(page.getByTestId("overlay")).toBeVisible();
  await expect(page).toHaveURL(`/photo/vrcxxxxxxa/?album=${TRIP}`);
  // The keys are the photo's, not the button's behind it.
  await expect(button(page)).not.toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(`/album/${TRIP}/`);
});

/** The slideshow's URL showing `id`, of the album. */
const urlOf = (id: string) => `/photo/${id}/slideshow/?album=${TRIP}`;

test("its URL follows the photo shown, and Back ends it", async ({ page }) => {
  await page.goto(`/album/${TRIP}/`);
  const length = await page.evaluate(() => history.length);
  await start(page);
  await expect(page).toHaveURL(urlOf("reaxxxxxxa"));
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(urlOf("vrcxxxxxxa"));
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(urlOf("reaxxxxxxb"));
  // One entry over the list's, however many photos.
  expect(await page.evaluate(() => history.length)).toBe(length + 1);

  await page.goBack();
  await expect(page.getByTestId("slideshow")).toHaveCount(0);
  await expect(page.getByTestId("overlay")).toHaveCount(0);
  await expect(page).toHaveURL(`/album/${TRIP}/`);
  // And Forward goes on from there.
  await page.goForward();
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxb");

  // Closed by hand, it is the list again too, not an entry more.
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(`/album/${TRIP}/`);
  await expect(page.getByTestId("slideshow")).toHaveCount(0);
  await expect(page.getByTestId("overlay")).toHaveCount(0);
  expect(await page.evaluate(() => history.length)).toBe(length + 1);
});

test("Forward before the screen is left keeps playing", async ({ page }) => {
  await page.goto(`/album/${TRIP}/`);
  // Slow to leave.
  await page.evaluate(() => {
    const real = document.exitFullscreen.bind(document);
    document.exitFullscreen = async () => {
      await new Promise((done) => setTimeout(done, 1000));
      await real();
      document.body.dataset.left = "yes";
    };
  });
  await start(page);
  await expect(page).toHaveURL(urlOf("reaxxxxxxa"));
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement !== null))
    .toBe(true);
  await page.goBack();
  await expect(page.getByTestId("slideshow")).toHaveCount(0);
  await page.goForward();
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxa");
  // The first one's screen is left only now.
  await expect(page.locator("body")).toHaveAttribute("data-left", "yes");
  await page.waitForTimeout(500);
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxa");
  await expect(page).toHaveURL(urlOf("reaxxxxxxa"));
});

test("its URL plays the same list from that photo", async ({ page }) => {
  await page.goto(urlOf("reaxxxxxxb"));
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxb");
  // The last of the album: round to the first.
  await page.keyboard.press("ArrowRight");
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxa");
  await expect(page).toHaveURL(urlOf("reaxxxxxxa"));
  // Reloaded, it goes on.
  await page.reload();
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxa");
  // Closed, the list is there, though no entry was under it.
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(`/album/${TRIP}/`);
  await expect(page.getByTestId("slideshow")).toHaveCount(0);
  await expect(page.getByTestId("gallery-tile")).toHaveCount(3);
});

test("its URL is the last photo's, however late its code loads", async ({
  page,
}) => {
  let late = 0;
  await page.route(/showInSlideshow/, async (route) => {
    late++;
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await page.goto(urlOf("reaxxxxxxb"));
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxb");
  await page.keyboard.press("ArrowRight");
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxa");
  await expect(page).toHaveURL(urlOf("reaxxxxxxa"));
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(urlOf("reaxxxxxxa"));
  expect(late).toBeGreaterThan(0);
});

test("its URL with an unknown camera plays every photo", async ({ page }) => {
  await page.goto("/photo/reaxxxxxxb/slideshow/?camera=nope");
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxb");
  await expect(page).toHaveURL("/photo/reaxxxxxxb/slideshow/");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/");
});

test("moving the mouse shows the pointer and the close button for a while", async ({
  page,
}) => {
  await page.goto("/");
  await start(page);
  const close = page.getByRole("button", { name: "閉じる" });
  const show = page.getByTestId("slideshow");
  // At first, then gone on its own.
  await expect(close).toHaveCSS("opacity", "1");
  await expect(close).toHaveCSS("opacity", "0");
  await expect(show).toHaveCSS("cursor", "none");
  await page.mouse.move(300, 300);
  await page.mouse.move(500, 400, { steps: 4 });
  await expect(close).toHaveCSS("opacity", "1");
  await expect(show).not.toHaveCSS("cursor", "none");
  // Not from under the pointer.
  await close.hover();
  await page.waitForTimeout(3_000);
  await expect(close).toHaveCSS("opacity", "1");
  await expect(show).toBeVisible();
});

test("the caption stays as long as its photo", async ({ page }) => {
  await page.goto(`/album/${TRIP}/`);
  await start(page);
  const caption = top(page).locator(".slideshow-caption");
  // Once faded in, for good.
  await caption.evaluate((el) =>
    Promise.all(el.getAnimations().map((a) => a.finished)),
  );
  await expect(caption).toHaveCSS("opacity", "1");
  await page.mouse.move(300, 300);
  await page.mouse.move(500, 400, { steps: 4 });
  await expect(page.getByRole("button", { name: "閉じる" })).toHaveCSS(
    "opacity",
    "1",
  );
  await expect(caption).toHaveCSS("opacity", "1");
  await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxa");
});

test("nothing to play: no button", async ({ page }) => {
  await page.goto("/?tag=film&tag=VRChat");
  await expect(page.getByTestId("result-count")).toHaveText("0 枚");
  await expect(button(page)).toHaveCount(0);
});

test.describe("with a finger", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("a swipe steps, a tap opens the photo", async ({ page }) => {
    await page.goto(`/album/${TRIP}/`);
    await button(page).tap();
    await expect(page.getByTestId("slideshow-slide")).toHaveCount(1);
    const cdp = await page.context().newCDPSession(page);
    const swipe = async (from: number, to: number) => {
      const touch = (type: "touchStart" | "touchMove", x: number) =>
        cdp.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: [{ x, y: 400 }],
        });
      await touch("touchStart", from);
      for (let i = 1; i <= 5; i++)
        await touch("touchMove", from + ((to - from) * i) / 5);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    };
    await swipe(300, 100);
    await expect(top(page)).toHaveAttribute("data-photo-id", "vrcxxxxxxa");
    await swipe(100, 300);
    await expect(top(page)).toHaveAttribute("data-photo-id", "reaxxxxxxa");
    // Also right after a swipe.
    await page.touchscreen.tap(200, 400);
    await expect(page.getByTestId("slideshow")).toHaveCount(0);
    await expect(page).toHaveURL(`/photo/reaxxxxxxa/?album=${TRIP}`);
    await page.goBack();
    // Once the close button is gone, the first tap brings it back.
    await button(page).tap();
    const close = page.getByRole("button", { name: "閉じる" });
    await expect(close).toHaveCSS("opacity", "0");
    await page.touchscreen.tap(200, 400);
    await expect(close).toHaveCSS("opacity", "1");
    await close.tap();
    await expect(page.getByTestId("slideshow")).toHaveCount(0);
    await expect(page.getByTestId("overlay")).toHaveCount(0);
  });
});
