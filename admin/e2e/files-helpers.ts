import { expect, type Page } from "@playwright/test";

// Shared by the specs that work on photos they upload into their own
// folders under /mock (the fake bucket, e2e/fake-b2.mjs), so the fixture
// rows other specs count stay as they are. Those specs run after the ones
// that count (file names from s on).

const port = Number(process.env.ADMIN_E2E_PORT) || 5175;
const fakeB2 = `http://127.0.0.1:${port + 2}`;

export const png = (name: string, seed: string) => ({
  name,
  mimeType: "image/png",
  buffer: Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(8 * 1024, seed),
  ]),
});

/**
 * A JPEG as Lightroom exports it, as far as the admin reads it: an XMP
 * packet with its CreatorTool, a few develop settings and two history
 * steps (no pixels). `seed` makes the bytes unique.
 */
export const retouchJpeg = (name: string, seed: string) => {
  const agent = "Adobe Lightroom Classic 14.0 (Windows)";
  const xmp =
    `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>` +
    `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
    `<rdf:Description xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"` +
    ` xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/" xmlns:stEvt="http://ns.adobe.com/xap/1.0/sType/ResourceEvent#"` +
    ` xmp:CreatorTool="${agent}" crs:Exposure2012="+0.35" crs:Contrast2012="+12"` +
    ` crs:Highlights2012="-40" crs:Shadows2012="+25" crs:Temperature="5600" crs:HasCrop="True"` +
    ` crs:Sharpness="40" crs:LuminanceSmoothing="10">` +
    `<xmpMM:History><rdf:Seq>` +
    `<rdf:li stEvt:action="derived" stEvt:when="2026-11-01T10:00:00+09:00" stEvt:softwareAgent="${agent}"/>` +
    `<rdf:li stEvt:action="saved" stEvt:when="2026-11-01T10:05:00+09:00" stEvt:softwareAgent="${agent}"/>` +
    `</rdf:Seq></xmpMM:History></rdf:Description></rdf:RDF></x:xmpmeta>` +
    `<!-- ${seed} --><?xpacket end="w"?>`;
  const app1 = Buffer.concat([
    Buffer.from("http://ns.adobe.com/xap/1.0/\0", "latin1"),
    Buffer.from(xmp, "utf8"),
  ]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(app1.length + 2);
  return {
    name,
    mimeType: "image/jpeg",
    buffer: Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe1]),
      length,
      app1,
      Buffer.from([0xff, 0xd9]),
    ]),
  };
};

export const uploadedKeys = async (page: Page): Promise<string[]> => {
  const res = await page.request.get(`${fakeB2}/__uploads`);
  return ((await res.json()) as { key: string }[]).map((u) => u.key);
};

/**
 * The drop zone and the upload buttons of `dir`, once the zone listens.
 * The URL changes before the page of a navigation is on screen, and the
 * zone's native listeners are attached by a visible task after that: a
 * file picked or dropped earlier goes to the folder shown before, or is
 * not seen at all.
 */
export const dropZoneOf = async (page: Page, dir: string) => {
  const zone = page.getByTestId("drop-zone");
  await expect(zone).toHaveAttribute("data-dir", dir);
  await expect(zone).toHaveAttribute("data-ready", "");
  for (const input of await page
    .locator("[data-testid=upload-input], [data-testid=upload-folder-input]")
    .all()) {
    await expect(input).toHaveAttribute("data-dir", dir);
  }
  return zone;
};

/** The field of a folder's name being edited (新しいフォルダ, 名前を変更). */
export const folderNameField = (page: Page) =>
  page.getByRole("textbox", { name: "フォルダ名", exact: true });

/**
 * 新しいフォルダ in the open folder `dir`, named `name` in its tile, and
 * then opened (unless `open` is false).
 */
export const newFolder = async (
  page: Page,
  dir: string,
  name: string,
  { open = true } = {},
) => {
  await page.getByRole("button", { name: "新しいフォルダ" }).click();
  const field = folderNameField(page);
  await expect(field).toBeFocused();
  await field.fill(name);
  await field.press("Enter");
  await expect(page.getByText(`${name} を作りました。`)).toBeVisible();
  await expect(field).toHaveCount(0);
  // Out of the way of what the spec does next (it stays a while, being
  // undoable, at the bottom of the window).
  await page
    .getByTestId("toast")
    .getByRole("button", { name: "閉じる", exact: true })
    .click();
  await expect(page.getByText(`${name} を作りました。`)).toHaveCount(0);
  if (!open) return;
  await tile(page, name).click();
  await expect(page).toHaveURL(
    new RegExp(`dir=${dir === "/" ? "" : dir}/${name}$`),
  );
};

/** A new folder under /mock with the given files uploaded into it. */
export const folderWith = async (page: Page, name: string, files: string[]) => {
  await page.goto("/media/?view=files&dir=/mock");
  await newFolder(page, "/mock", name);
  await dropZoneOf(page, `/mock/${name}`);
  await page
    .getByTestId("upload-input")
    .setInputFiles(files.map((f) => png(f, `${name}/${f}`)));
  // Up to 150 files at 2–3 at a time: the default 5 s is not enough on a
  // busy CI runner, so allow time per file.
  await expect(
    page.getByTestId("upload-panel").getByRole("heading"),
  ).toHaveText(`${files.length} 件アップロードしました`, {
    timeout: 10_000 + files.length * 300,
  });
  await page.getByRole("button", { name: "閉じる" }).click();
  // The view reloads once the uploads are photos: wait for every tile
  // (150 of them can take more than 5 s to render on CI, too).
  await expect(tiles(page)).toHaveCount(files.length, {
    timeout: 10_000 + files.length * 50,
  });
  // ...and may reload once more (checks of uploads): let it settle, or
  // the next click can land on an element that is being replaced.
  await page.waitForLoadState("networkidle");
};

export const tiles = (page: Page) => page.getByTestId("file-tile");

/** A tile (an option named after the photo or folder). */
export const tile = (page: Page, name: string) =>
  page.getByRole("option", { name, exact: true });

/** A tile's tick mark: a click on it picks the tile. */
export const tick = (page: Page, name: string) =>
  tile(page, name).getByTestId("tile-check");
