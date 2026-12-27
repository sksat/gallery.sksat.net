import { $, component$, sync$, useSignal } from "@builder.io/qwik";
import { useLocation } from "@builder.io/qwik-city";

import { PLACES, sectionOf } from "./section";

/**
 * The site's places, the same on every page.
 *
 * With a mouse (`menu:`, src/global.css): a menu under a button at the left
 * end of the page's first line, which leaves room for it (`menu:pl-12` or
 * so). It opens while the pointer rests on the button; a click keeps it
 * open, and is how the keyboard and a finger open it. Esc, a press outside
 * or the focus leaving close it.
 *
 * Else (`bar:`): a bar at the bottom of the screen. It leaves while the page
 * scrolls down and is back on the way up, at both ends of the page and when
 * a link in it has the focus.
 *
 * An open photo covers both (z-10, later in the page).
 */
export const SiteNav = component$(() => {
  const { url } = useLocation();
  const here = sectionOf(url);
  const root = useSignal<HTMLElement>();
  const button = useSignal<HTMLButtonElement>();
  const open = useSignal(false);
  /** Opened by a click: the pointer leaving does not close it. */
  const kept = useSignal(false);
  const timer = useSignal(0);

  const set = $((to: boolean, keep = false) => {
    window.clearTimeout(timer.value);
    open.value = to;
    kept.value = keep;
  });

  return (
    <nav
      ref={root}
      aria-label="サイト"
      data-open={open.value ? "" : undefined}
      // sync$: it runs on every scroll, with no code to load first.
      window:onScroll$={sync$((_: Event, nav: HTMLElement) => {
        const end = document.documentElement.scrollHeight - innerHeight;
        // Within the page: iOS scrolls past both ends and back.
        const y = Math.min(Math.max(scrollY, 0), end);
        const last = nav.dataset.y;
        if (y < 48 || y > end - 8) nav.removeAttribute("data-away");
        else if (last !== undefined) {
          // A small move is a finger at rest, not a direction.
          if (Math.abs(y - Number(last)) < 8) return;
          nav.toggleAttribute("data-away", y > Number(last));
        }
        nav.dataset.y = String(y);
      })}
      onPointerEnter$={(e: PointerEvent) => {
        if (e.pointerType !== "mouse" || kept.value) return;
        window.clearTimeout(timer.value);
        timer.value = window.setTimeout(() => void set(true), 80);
      }}
      // A moment later: the way to a link may cut a corner.
      onPointerLeave$={(e: PointerEvent) => {
        if (e.pointerType !== "mouse" || kept.value) return;
        window.clearTimeout(timer.value);
        timer.value = window.setTimeout(() => void set(false), 250);
      }}
      onFocusOut$={(e: FocusEvent) => {
        const to = e.relatedTarget as Node | null;
        if (open.value && to && !root.value?.contains(to)) void set(false);
      }}
      // On an element: see gallery.tsx on why not useOnDocument.
      document:onPointerDown$={(e: PointerEvent) => {
        const t = e.target as Node | null;
        if (open.value && t && !root.value?.contains(t)) void set(false);
      }}
      document:onKeyDown$={(e: KeyboardEvent) => {
        if (e.key !== "Escape" || !open.value) return;
        if (root.value?.contains(document.activeElement)) button.value?.focus();
        void set(false);
      }}
      class="group/nav bar:fixed bar:inset-x-0 bar:bottom-0 bar:h-(--site-nav-h) bar:border-t bar:border-white/10 bar:bg-[#0e1126]/95 bar:px-0.5 bar:backdrop-blur-md bar:transition-transform bar:duration-200 bar:motion-reduce:transition-none bar:data-away:not-has-focus-visible:translate-y-full menu:absolute menu:top-2 menu:left-3 z-10"
    >
      <button
        ref={button}
        type="button"
        data-testid="site-menu-button"
        aria-label="メニュー"
        aria-expanded={open.value}
        aria-controls="site-menu"
        class="menu:grid hidden size-9 place-items-center rounded-lg bg-white/[0.07] text-white transition-colors group-data-open/nav:bg-white/15 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
        onClick$={() => (kept.value ? set(false) : set(true, true))}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
      <div
        id="site-menu"
        data-testid="site-menu"
        // `before`: the gap under the button, so that the pointer stays in.
        class="bar:flex bar:h-full menu:invisible menu:absolute menu:top-full menu:left-0 menu:mt-1.5 menu:w-44 menu:origin-top-left menu:scale-95 menu:rounded-xl menu:bg-[#0c0f22] menu:p-1.5 menu:opacity-0 menu:shadow-2xl menu:ring-1 menu:ring-white/15 menu:transition-[opacity,scale,visibility] menu:duration-150 menu:before:absolute menu:before:inset-x-0 menu:before:-top-1.5 menu:before:h-1.5 menu:motion-reduce:transition-none menu:group-data-open/nav:visible menu:group-data-open/nav:scale-100 menu:group-data-open/nav:opacity-100"
        // Closed if the page comes back from the history.
        onClick$={() => set(false)}
      >
        {/* Plain <a>s: see the note in components/layout/header.tsx. */}
        {PLACES.map(({ href, label, icon }) => (
          <a
            key={href}
            href={href}
            aria-current={
              href !== here
                ? undefined
                : url.pathname === href
                  ? "page"
                  : "true"
            }
            // `!`: the site's unlayered `a { color }` beats utilities.
            class={[
              "bar:flex-auto bar:flex-col bar:justify-center bar:gap-1.5 bar:rounded-xl menu:h-11 menu:gap-3 menu:rounded-lg menu:px-3 flex items-center text-sm whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white",
              href === here
                ? "menu:bg-white/[0.07] font-semibold !text-white"
                : "menu:hover:bg-white/[0.07] !text-white/65 hover:!text-white",
            ]}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="22"
              height="22"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
              class={href === here && "text-[var(--color-accent)]"}
            >
              <path d={icon} />
            </svg>
            {label}
          </a>
        ))}
      </div>
    </nav>
  );
});
