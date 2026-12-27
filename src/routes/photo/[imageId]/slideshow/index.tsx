import type { DocumentHead } from "@builder.io/qwik-city";

import { photoHead } from "../layout";

// The slideshow of the list carried in the query, from this photo on: the
// same page as the photo's URL, where the gallery reads from its own URL
// what to play.
export { default } from "../index";

export const head: DocumentHead = photoHead;
