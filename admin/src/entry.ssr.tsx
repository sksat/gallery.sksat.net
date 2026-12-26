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
    // file arrived was lost.
    qwikLoader: "inline",
    containerAttributes: {
      lang: "ja",
      ...opts.containerAttributes,
    },
  });
}
