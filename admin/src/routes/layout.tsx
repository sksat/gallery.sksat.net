import { component$, Slot } from "@builder.io/qwik";
import { Link, routeLoader$, useLocation } from "@builder.io/qwik-city";
import { MetadataReader } from "~/components/metadata-reader";
import { ResizeMaker } from "~/components/resize-maker";
import { TabBar } from "~/components/tab-bar";
import { ThemeToggle } from "~/components/theme-toggle";
import { listPlatforms } from "~/lib/db-platform";
import { getDB } from "~/lib/env";
import { BUILTIN_PLATFORMS, type Platform } from "~/lib/platform";

/**
 * Every platform, in order: the names, kinds and choices of every page
 * (platformOf in src/lib/platform.ts). A component that uses it reads
 * `.value` in every render, not only in a branch shown later, so that the
 * list is sent to the browser. A few rows; without D1 (previews, vite dev)
 * the two built-in ones, so the pages still render.
 */
export const usePlatformList = routeLoader$<Platform[]>(
  async ({ platform }) => {
    try {
      return await listPlatforms(getDB(platform));
    } catch (err) {
      console.error("layout: reading the platforms failed:", err);
      return [...BUILTIN_PLATFORMS];
    }
  },
);

const NAV = [
  {
    href: "/",
    label: "ダッシュボード",
    // /analytics/ is the dashboard's access card in full.
    match: (p: string) => p === "/" || p.startsWith("/analytics"),
  },
  {
    href: "/media/",
    label: "写真",
    match: (p: string) => p.startsWith("/media"),
  },
  {
    href: "/camera/",
    label: "カメラ",
    match: (p: string) => p === "/camera" || p.startsWith("/camera/"),
  },
  {
    href: "/album/",
    label: "アルバム",
    match: (p: string) => p.startsWith("/album"),
  },
  {
    href: "/calendar/",
    label: "カレンダー",
    match: (p: string) => p.startsWith("/calendar"),
  },
  {
    href: "/map/",
    label: "地図",
    match: (p: string) => p.startsWith("/map"),
  },
  { href: "/tag/", label: "タグ", match: (p: string) => p.startsWith("/tag") },
  {
    href: "/platform/",
    label: "プラットフォーム",
    match: (p: string) => p.startsWith("/platform"),
  },
  {
    href: "/setting/",
    label: "設定",
    match: (p: string) => p.startsWith("/setting"),
  },
];

/** The sections in the phone tab bar; the others are in its menu. */
const TABS = 3;

// sm and up: one header with the nav and the theme toggle. Phones: a slim
// top bar (badge, section name, a menu holding the theme toggle) and the
// sections as a tab bar at the bottom, in thumb reach.
export default component$(() => {
  const loc = useLocation();
  const path = loc.url.pathname;
  const items = NAV.map(({ href, label, match }) => ({
    href,
    label,
    active: match(path),
  }));
  const section = items.find((i) => i.active && i.href !== "/");

  return (
    <>
      <header class="sticky top-0 z-20 border-b border-zinc-200 bg-white/85 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/85">
        <div class="mx-auto flex h-12 max-w-6xl items-center gap-3 px-4 sm:h-14 sm:gap-6 sm:px-6">
          <Link
            prefetch="js"
            href="/"
            class="flex shrink-0 items-center gap-2 rounded font-semibold tracking-tight"
          >
            <span
              aria-hidden="true"
              class="grid size-7 place-items-center rounded-md bg-sky-600 text-xs font-bold text-white"
            >
              GA
            </span>
            {/* Between sm and lg the nav needs the room. */}
            <span
              class={section ? "sr-only lg:not-sr-only" : "sm:max-lg:sr-only"}
            >
              Gallery Admin
            </span>
          </Link>
          {section && (
            <span
              aria-hidden="true"
              class="truncate text-base font-semibold sm:hidden"
            >
              {section.label}
            </span>
          )}
          <nav
            aria-label="メイン"
            class="hidden min-w-0 items-center gap-1 overflow-x-auto text-sm sm:flex"
          >
            {items.map((item) => (
              <Link
                prefetch="js"
                key={item.href}
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                class={[
                  "inline-flex shrink-0 items-center rounded-md px-3 py-1.5 font-medium transition-colors",
                  item.active
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100",
                ]}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          {/* Pushes what follows to the right; a spinner while reading. */}
          <MetadataReader />
          {/* A spinner while resized copies are made. */}
          <ResizeMaker />
          <div class="hidden sm:block">
            <ThemeToggle />
          </div>
          {/* Phones: settings behind a small menu. */}
          {/* Keyed by path: closed again after moving to another page. */}
          <details key={path} class="relative sm:hidden">
            <summary
              aria-label="メニュー"
              class="grid size-11 cursor-pointer list-none place-items-center rounded-md text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800 [&::-webkit-details-marker]:hidden"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="currentColor"
                class="size-5"
              >
                <circle cx="5" cy="12" r="1.75" />
                <circle cx="12" cy="12" r="1.75" />
                <circle cx="19" cy="12" r="1.75" />
              </svg>
            </summary>
            <div class="absolute top-full right-0 z-30 mt-1 w-56 rounded-xl border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
              {items.slice(TABS).map((item) => (
                <Link
                  prefetch="js"
                  key={item.href}
                  href={item.href}
                  aria-current={item.active ? "page" : undefined}
                  class="flex h-11 items-center rounded-lg px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  {item.label}
                </Link>
              ))}
              <ThemeToggle menu />
            </div>
          </details>
        </div>
      </header>
      <main class="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <Slot />
      </main>
      <TabBar items={items.slice(0, TABS)} />
    </>
  );
});
