/**
 * Up from a page to the list it is in, as its first line (inline). `menu:`:
 * beside the site's menu button (site-nav.tsx).
 */
export const BackLink = (props: { href: string; label: string }) => (
  // Plain <a>: see the note in components/layout/header.tsx.
  <a
    href={props.href}
    class="menu:ml-12 menu:min-h-9 inline-flex min-h-10 items-center text-sm !text-white/65 hover:!text-white sm:min-h-8"
  >
    <span aria-hidden="true" class="whitespace-pre">
      {"← "}
    </span>
    {props.label}
  </a>
);
