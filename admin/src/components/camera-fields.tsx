import { component$ } from "@builder.io/qwik";
import { z } from "@builder.io/qwik-city";
import { CAMERA_KINDS, type CameraKind } from "~/lib/types";
import {
  MAX_CAMERA_DESCRIPTION_LEN,
  MAX_CAMERA_FIELD_LEN,
  MAX_CAMERA_SLUG_LEN,
  MAX_CAMERA_URL_LEN,
} from "~/lib/validate";
import { field, label, muted, textarea } from "./ui";

export const CAMERA_KIND_LABELS: Record<CameraKind, string> = {
  digital: "デジタルカメラ",
  film: "フィルムカメラ",
  phone: "スマートフォン",
  virtual: "バーチャルカメラ",
  scanner: "スキャナー",
};

/**
 * zod$ shape shared by the create and edit actions. Only coarse caps here;
 * validateCamera (src/lib/validate.ts) is the real contract.
 */
export const cameraFormSchema = {
  slug: z.string().max(MAX_CAMERA_SLUG_LEN + 50),
  name: z.string().max(MAX_CAMERA_FIELD_LEN + 50),
  manufacturer: z
    .string()
    .max(MAX_CAMERA_FIELD_LEN + 50)
    .default(""),
  manufacturer_url: z
    .string()
    .max(MAX_CAMERA_URL_LEN + 50)
    .default(""),
  model: z
    .string()
    .max(MAX_CAMERA_FIELD_LEN + 50)
    .default(""),
  kind: z.string().max(20).default(""),
  product_url: z
    .string()
    .max(MAX_CAMERA_URL_LEN + 50)
    .default(""),
  description: z
    .string()
    .max(MAX_CAMERA_DESCRIPTION_LEN + 50)
    .default(""),
};

export type CameraFieldValues = {
  slug: string;
  name: string;
  manufacturer: string | null;
  manufacturer_url: string | null;
  model: string | null;
  kind: CameraKind | null;
  product_url: string | null;
  description: string | null;
};

const legend = "text-sm font-semibold text-zinc-900 dark:text-zinc-100";

/** The inputs of the camera create/edit form (the page owns <Form>). */
export const CameraFields = component$<{ values?: CameraFieldValues }>(
  ({ values }) => (
    <>
      <fieldset class="space-y-3">
        <legend class={legend}>基本</legend>
        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label for="camera-name" class={label}>
              名前
            </label>
            <input
              id="camera-name"
              type="text"
              name="name"
              required
              value={values?.name ?? ""}
              placeholder="例: VirtualLens2"
              maxLength={MAX_CAMERA_FIELD_LEN}
              class={field}
            />
          </div>
          <div>
            <label for="camera-slug" class={label}>
              スラッグ (URL)
            </label>
            <input
              id="camera-slug"
              type="text"
              name="slug"
              required
              value={values?.slug ?? ""}
              placeholder="例: virtuallens2"
              maxLength={MAX_CAMERA_SLUG_LEN}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              autoCapitalize="off"
              autoCorrect="off"
              spellcheck={false}
              aria-describedby="camera-slug-help"
              class={field}
            />
            <p id="camera-slug-help" class={["mt-1 text-xs", muted]}>
              公開サイトの URL は <code>/camera/&lt;スラッグ&gt;/</code>{" "}
              です。英小文字・数字・ハイフンが使えます。変えると今までのリンクは開けなくなります。
            </p>
          </div>
        </div>
        <div class="max-w-xs">
          <label for="camera-kind" class={label}>
            種類
          </label>
          <select id="camera-kind" name="kind" class={field}>
            <option value="" selected={!values?.kind}>
              (指定なし)
            </option>
            {CAMERA_KINDS.map((k) => (
              <option key={k} value={k} selected={values?.kind === k}>
                {CAMERA_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
      </fieldset>

      <fieldset class="space-y-3">
        <legend class={legend}>メーカーと機種</legend>
        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label for="camera-manufacturer" class={label}>
              メーカー
            </label>
            <input
              id="camera-manufacturer"
              type="text"
              name="manufacturer"
              value={values?.manufacturer ?? ""}
              placeholder="例: logilabo"
              maxLength={MAX_CAMERA_FIELD_LEN}
              class={field}
            />
          </div>
          <div>
            <label for="camera-manufacturer-url" class={label}>
              メーカーの Web サイト
            </label>
            <input
              id="camera-manufacturer-url"
              type="url"
              name="manufacturer_url"
              value={values?.manufacturer_url ?? ""}
              placeholder="https://"
              maxLength={MAX_CAMERA_URL_LEN}
              class={field}
            />
          </div>
          <div>
            <label for="camera-model" class={label}>
              機種
            </label>
            <input
              id="camera-model"
              type="text"
              name="model"
              value={values?.model ?? ""}
              placeholder="例: VirtualLens2"
              maxLength={MAX_CAMERA_FIELD_LEN}
              class={field}
            />
          </div>
        </div>
      </fieldset>

      <fieldset class="space-y-3">
        <legend class={legend}>詳細</legend>
        <div>
          <label for="camera-product-url" class={label}>
            製品ページ
          </label>
          <input
            id="camera-product-url"
            type="url"
            name="product_url"
            value={values?.product_url ?? ""}
            placeholder="https://"
            maxLength={MAX_CAMERA_URL_LEN}
            class={field}
          />
        </div>
        <div>
          <label for="camera-description" class={label}>
            説明
          </label>
          <textarea
            id="camera-description"
            name="description"
            rows={4}
            maxLength={MAX_CAMERA_DESCRIPTION_LEN}
            class={textarea}
            value={values?.description ?? ""}
          />
        </div>
      </fieldset>
    </>
  ),
);
