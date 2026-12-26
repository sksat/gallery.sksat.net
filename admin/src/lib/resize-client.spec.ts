import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLAIM_STALE_MS } from "@shared/resized/claim";
import type { ClaimedPhoto } from "./resized";
import {
  browserResizeDeps,
  clearDone,
  isDone,
  releaseHeld,
  setDone,
} from "./resize-client";

const NOW = 1_800_000_000_000;

afterEach(() => vi.unstubAllGlobals());

describe("remembering that nothing is waiting", () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => kept.set(k, v),
      removeItem: (k: string) => kept.delete(k),
    });
  });

  it("holds until a claim abandoned meanwhile has expired", () => {
    expect(isDone(NOW)).toBe(false);
    setDone(NOW);
    expect(isDone(NOW + CLAIM_STALE_MS)).toBe(true);
    expect(isDone(NOW + CLAIM_STALE_MS + 1)).toBe(false);
  });

  it("ends when photos are waiting again", () => {
    setDone(NOW);
    clearDone();
    expect(isDone(NOW)).toBe(false);
  });
});

describe("the claims of a page being left", () => {
  const photo = (id: number, claim: string): ClaimedPhoto => ({
    id,
    publicId: `p${id}`,
    claim,
    source: { id, storage: "b2", key: `/a/${id}.png`, role: "original" },
    rotation: 0,
    caption: null,
  });

  it("are given up once, but for the photos the server has answered for", async () => {
    const answers: Response[] = [];
    const fetched = vi.fn(async () => answers.shift() ?? Response.json({}));
    vi.stubGlobal("fetch", fetched);
    const deps = browserResizeDeps(async () => {});
    const photos = [1, 2, 3, 4].map((id) => photo(id, "making:a"));
    answers.push(Response.json({ photos, more: false }));
    await deps.claim([1, 2, 3, 4]);
    answers.push(Response.json({ ok: true }));
    await deps.store(photos[0], []);
    answers.push(new Response(null, { status: 500 }));
    await expect(deps.store(photos[1], [])).rejects.toThrow("HTTP 500");

    fetched.mockClear();
    releaseHeld();
    releaseHeld();
    expect(fetched.mock.calls).toEqual([
      [
        "/api/resized",
        expect.objectContaining({
          body: JSON.stringify({ ids: [3, 4], release: "making:a" }),
          keepalive: true,
        }),
      ],
    ]);
  });
});
