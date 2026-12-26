import { component$ } from "@builder.io/qwik";
import {
  QwikCityProvider,
  RouterOutlet,
  ServiceWorkerRegister,
} from "@builder.io/qwik-city";

import { folderPickerInitScript } from "./lib/folder-picker";
import { themeInitScript } from "./lib/theme";

import "./global.css";

export default component$(() => {
  return (
    <QwikCityProvider>
      <head>
        <meta charSet="utf-8" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
        />
        {/* Runs before <body> is parsed, so a stored theme never flashes. */}
        <script dangerouslySetInnerHTML={themeInitScript} />
        <script dangerouslySetInnerHTML={folderPickerInitScript} />
        <link rel="manifest" href="/manifest.json" />
        <title>Gallery Admin</title>
      </head>
      <body>
        <RouterOutlet />
        <ServiceWorkerRegister />
      </body>
    </QwikCityProvider>
  );
});
