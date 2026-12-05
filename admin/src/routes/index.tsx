import { component$ } from "@builder.io/qwik";
import { Link, routeLoader$, type DocumentHead } from "@builder.io/qwik-city";
import { AccessCard } from "~/components/access-card";
import { CostCard } from "~/components/cost-card";
import { D1Card } from "~/components/d1-card";
import { StorageCard } from "~/components/storage-card";
import { buttonSecondary, card, muted } from "~/components/ui";
import { defaultCache, graphqlEndpoint } from "~/lib/cf-graphql";
import { loadCost, type CostSummary } from "~/lib/cost";
import {
  fetchD1Usage,
  getAnalyticsConfig,
  type D1UsageResult,
} from "~/lib/d1-usage";
import { loadAccess, type AccessData } from "~/lib/access-load";
import { getDB, getImageBase } from "~/lib/env";
import {
  fetchStorageRows,
  summarizeStorage,
  type StorageSummary,
} from "~/lib/storage";
import { DEFAULT_ACCESS_RANGE } from "~/lib/web-analytics";

type DashboardData = {
  /** null without a D1 binding (pnpm dev, previews); "error" if the query failed. */
  storage: StorageSummary | null | "error";
  dbBytes: number | null;
  usage: D1UsageResult;
  /** The default range (24 hours); the others are on /analytics/. */
  access: AccessData;
  imageBase: string | null;
  cost: CostSummary;
};

/** How many of the most viewed photos the summary shows. */
const SUMMARY_PHOTOS = 6;

// The dashboard renders without D1 or the analytics token (the cards then
// say so), so neither is an error page here.
export const useDashboard = routeLoader$<DashboardData>(
  async ({ platform, url }) => {
    const deps = {
      fetch,
      cache: defaultCache(),
      now: new Date(),
      endpoint: graphqlEndpoint(platform, url),
    };
    const usagePromise = fetchD1Usage(getAnalyticsConfig(platform), deps);
    const imageBase = getImageBase(platform);
    let db: D1Database | null = null;
    try {
      db = getDB(platform);
    } catch (err) {
      console.error("/ loader: getDB failed:", err);
    }
    const accessPromise = loadAccess(
      platform,
      db,
      DEFAULT_ACCESS_RANGE,
      deps,
      { photos: SUMMARY_PHOTOS, pages: 0 },
      "/ loader",
    );
    const costPromise = loadCost(platform, db, usagePromise, deps, "/ loader");
    const [storage, usage, access, cost] = await Promise.all([
      db
        ? fetchStorageRows(db).catch((err) => {
            console.error("/ loader: storage query failed:", err);
            return "error" as const;
          })
        : null,
      usagePromise,
      accessPromise,
      costPromise,
    ]);
    const common = { usage, access, imageBase, cost };
    if (storage === null || storage === "error") {
      return { ...common, storage, dbBytes: null };
    }
    return {
      ...common,
      storage: summarizeStorage(storage.rows),
      dbBytes: storage.dbBytes,
    };
  },
);

export default component$(() => {
  const data = useDashboard();
  return (
    <div class="space-y-8">
      <div>
        <h1 class="text-2xl font-bold tracking-tight sm:text-3xl">
          ダッシュボード
        </h1>
        <p class={["mt-2 max-w-2xl text-sm", muted]}>
          gallery.sksat.net の管理画面です。Cloudflare Access で保護しています。
        </p>
      </div>

      <div class="grid gap-4 lg:grid-cols-3">
        <div class="lg:col-span-2">
          <StorageCard summary={data.value.storage} />
        </div>
        <D1Card dbBytes={data.value.dbBytes} usage={data.value.usage} />
      </div>

      <CostCard summary={data.value.cost} />

      <AccessCard data={data.value.access} imageBase={data.value.imageBase} />

      <div class="grid gap-4 md:grid-cols-2">
        <section class={[card, "flex flex-col p-5"]}>
          <h2 class="text-base font-semibold">写真</h2>
          <p class={["mt-1 flex-1 text-sm", muted]}>
            すべての写真の公開範囲・プラットフォーム・カメラ・タグを編集できます。保存した変更は
            1 分ほどで公開サイトに反映されます。
          </p>
          <div class="mt-4">
            <Link prefetch="js" href="/media/" class={buttonSecondary}>
              写真を開く →
            </Link>
          </div>
        </section>

        <section class={[card, "flex flex-col p-5"]}>
          <h2 class="text-base font-semibold">カメラ</h2>
          <p class={["mt-1 flex-1 text-sm", muted]}>
            カメラをメーカー・製品ページ・画像とあわせて登録し、写真に結び付けます。
          </p>
          <div class="mt-4">
            <Link prefetch="js" href="/camera/" class={buttonSecondary}>
              カメラを開く →
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
});

export const head: DocumentHead = {
  title: "ダッシュボード — Admin",
  meta: [
    {
      name: "description",
      content: "gallery.sksat.net の管理画面",
    },
  ],
};
