/**
 * WHAT IS THIS FILE?
 *
 * SSR entry point, in all cases the application is rendered outside the browser, this
 * entry point will be the common one.
 *
 * - Server (express, cloudflare...)
 * - pnpm start
 * - pnpm preview
 * - pnpm run build
 *
 */
import {
  renderToStream,
  type RenderToStreamOptions,
} from "@builder.io/qwik/server";
import { manifest } from "@qwik-client-manifest";
import Root from "./root";

export default function (opts: RenderToStreamOptions) {
  return renderToStream(<Root />, {
    manifest,
    ...opts,
    // In the page (3 KB) rather than a file it loads: a click before that
    // file arrived was lost. The dev server, which the E2E run on, always
    // has it in the page.
    qwikLoader: "inline",
    // Use container attributes to set attributes on the html tag.
    containerAttributes: {
      lang: "ja",
      ...opts.containerAttributes,
    },
  });
}
