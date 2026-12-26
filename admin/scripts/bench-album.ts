// Rows read (D1's billing unit) by the album queries on a local D1
// (Miniflare), with every migration applied and synthetic photos: 5,000
// photos, 50 albums, each photo in one album on average. The functions
// themselves run, on a D1 that adds up `rows_read`. Nothing is persisted.
// Run with: pnpm tsx scripts/bench-album.ts [photos] [albums]
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getPlatformProxy, unstable_splitSqlQuery } from "wrangler";
import * as api from "../../workers/api/src/album";
import { listPublicMedia } from "../../workers/api/src/query";
import {
  addToAlbum,
  albumFromTag,
  getAlbum,
  listAlbumChoices,
  listAlbums,
  listPhotoAlbums,
  moveInAlbum,
  planTagAlbum,
  removeFromAlbum,
} from "../src/lib/db-album";

const adminRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const N = Number(process.argv[2] ?? "5000");
const ALBUMS = Number(process.argv[3] ?? "50");
/** The size of album 1; the others share the rest. */
const BIG = 217;

const proxy = await getPlatformProxy<{ DB: D1Database }>({
  configPath: resolve(adminRoot, "wrangler.jsonc"),
  persist: false,
  remoteBindings: false,
});
const db = proxy.env.DB;
for (const f of readdirSync(resolve(adminRoot, "migrations"))
  .filter((name) => name.endsWith(".sql"))
  .sort()) {
  const sql = readFileSync(resolve(adminRoot, "migrations", f), "utf8");
  await db.batch(unstable_splitSqlQuery(sql).map((s) => db.prepare(s)));
}

// Half the photos public, a tenth unlisted, the rest private; BIG of them
// with the tag "trip".
await db
  .prepare(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)
     INSERT INTO media (file, platform, timestamp, visibility, status, tags, size)
     SELECT '/VRChat/2026/p' || i || '.png', 'VRChat',
       strftime('%Y-%m-%dT%H:%M:%SZ', 1767225600 + i * 3600, 'unixepoch'),
       CASE WHEN i % 10 < 5 THEN 'public' WHEN i % 10 = 5 THEN 'unlisted' ELSE 'private' END,
       'ready', CASE WHEN i <= ?2 THEN '["trip","film"]' ELSE '["film"]' END, 1000000
     FROM n`,
  )
  .bind(N, BIG)
  .run();
await db.batch([
  db.prepare("INSERT INTO tag (name, public) VALUES ('trip', 1), ('film', 1)"),
  db
    .prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)
       INSERT INTO album (id, public_id, title, visibility)
       SELECT i, 'abxxxxxx' || substr('abcdefghjk', i / 10 + 1, 1) || substr('abcdefghjk', i % 10 + 1, 1),
         'Album ' || i, CASE WHEN i % 5 = 0 THEN 'private' ELSE 'public' END FROM n`,
    )
    .bind(ALBUMS),
  db
    .prepare(
      `INSERT INTO album_media (album_id, media_id)
       SELECT CASE WHEN id <= ?1 THEN 1 ELSE 2 + id % (?2 - 1) END, id FROM media`,
    )
    .bind(BIG, ALBUMS),
]);

/** Runs `f` on a D1 that adds up the rows its statements read. */
const measure = async (name: string, f: (db: D1Database) => unknown) => {
  let rows = 0;
  let written = 0;
  const inner = new WeakMap<object, D1PreparedStatement>();
  const count = <T extends { meta: D1Meta }>(r: T): T => {
    rows += r.meta.rows_read;
    written += r.meta.rows_written;
    return r;
  };
  const wrap = (s: D1PreparedStatement): D1PreparedStatement => {
    const w = {
      bind: (...a: unknown[]) => wrap(s.bind(...a)),
      all: async () => count(await s.all()),
      run: async () => count(await s.run()),
      first: async (column?: string) => {
        const row = (count(await s.all()).results[0] ?? null) as Record<
          string,
          unknown
        > | null;
        return column && row ? row[column] : row;
      },
    } as unknown as D1PreparedStatement;
    inner.set(w, s);
    return w;
  };
  const counting = {
    prepare: (sql: string) => wrap(db.prepare(sql)),
    batch: async (list: D1PreparedStatement[]) =>
      (await db.batch(list.map((s) => inner.get(s)!))).map(count),
  } as unknown as D1Database;
  const result = await f(counting);
  console.log(
    `${name.padEnd(46)} ${String(rows).padStart(7)} read ${String(written).padStart(6)} written`,
  );
  return result;
};

const publicId = (await db
  .prepare("SELECT public_id FROM album WHERE id = 1")
  .first<string>("public_id"))!;

console.log(`${N} photos, ${ALBUMS} albums, album 1 has ${BIG} photos\n`);
const list = await measure("public: album list", (d) => api.listAlbums(d));
const page = await measure("public: album page", (d) =>
  api.getAlbum(d, publicId),
);
const media = await measure("public: /api/media (unchanged)", (d) =>
  listPublicMedia(d),
);
await measure("admin: album list", (d) => listAlbums(d));
await measure("admin: album page", (d) => getAlbum(d, 1));
await measure("admin: photo edit page, its albums", (d) =>
  listPhotoAlbums(d, 1),
);
await measure("admin: 「アルバムに追加」 dialog (100 photos)", (d) =>
  listAlbumChoices(
    d,
    Array.from({ length: 100 }, (_, i) => i + 1),
  ),
);
const some = Array.from({ length: 100 }, (_, i) => BIG + 1 + i);
await measure("admin: add 100 photos", (d) => addToAlbum(d, 1, some));
await measure("admin: take out 100 photos", (d) => removeFromAlbum(d, 1, some));
await measure("admin: move a photo to the front", (d) =>
  moveInAlbum(d, 1, [BIG], 1),
);
await measure("admin: tag → album, dialog", (d) => planTagAlbum(d, "trip"));
await measure("admin: tag → album", (d) => albumFromTag(d, "trip"));

// Not built: what they would cost.
console.log("\nNot built:");
await measure("membership in the media list (public albums)", (d) =>
  d
    .prepare(
      `SELECT am.media_id, a.public_id FROM album a
         CROSS JOIN album_media am ON am.album_id = a.id
         CROSS JOIN media m ON m.id = am.media_id AND m.visibility = 'public'
       WHERE a.visibility = 'public'`,
    )
    .all(),
);
await measure("search in titles and descriptions, on the server", (d) =>
  d
    .prepare(
      "SELECT id FROM album WHERE visibility = 'public' AND (title LIKE ?1 OR description LIKE ?1)",
    )
    .bind("%trip%")
    .all(),
);
const items = media as { id: string }[];
const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
const gzip = async (v: unknown) =>
  (
    await new Response(
      new Blob([JSON.stringify(v)])
        .stream()
        .pipeThrough(new CompressionStream("gzip")),
    ).arrayBuffer()
  ).byteLength;
const ids = (list as { id: string }[]).map((a) => a.id);
const withAlbums = items.map((m, i) => ({
  ...m,
  albums: [ids[i % ids.length]],
}));
console.log(
  `/api/media: ${bytes(items)} bytes (gzip ${await gzip(items)}); with album ids ${bytes(withAlbums)} (gzip ${await gzip(withAlbums)})`,
);
console.log(
  `/api/album: ${bytes(list)} bytes (gzip ${await gzip(list)}); /api/album/<id>: ${bytes(page)} bytes (gzip ${await gzip(page)})`,
);

await proxy.dispose();
