/**
 * The title of a list's page, as its first line (inline). `menu:`: beside
 * the site's menu button (site-nav.tsx).
 */
export const PageTitle = (props: { title: string }) => (
  <h1 class="menu:mt-0 menu:pl-12 mt-2 mb-4 text-2xl font-semibold tracking-tight sm:text-3xl">
    {props.title}
  </h1>
);
