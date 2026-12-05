import { component$ } from "@builder.io/qwik";
import { StatePanel } from "./state-panel";

// Rendered when a route loader catches a `getDB` failure (no D1 binding
// in the current runtime — e.g. `pnpm dev` instead of `pnpm serve`, or a
// preview deployment, which deliberately has no D1; see wrangler.jsonc).
// The verbose error stays in the worker logs; the page shows a generic
// pointer.
export const MissingBindingError = component$<{ backHref: string }>(
  ({ backHref }) => (
    <StatePanel
      tone="error"
      title="データベースに接続できません"
      action={{ href: backHref, label: "← 戻る" }}
    >
      <p>この環境には D1 のバインディングがありません。</p>
      <p class="mt-2">
        ローカルでは <code>pnpm dev</code> ではなく <code>pnpm serve</code>{" "}
        で開いてください。プレビューにはデータベースがありません。本番では
        Worker のログを確認してください。
      </p>
    </StatePanel>
  ),
);
