// Which of the site's tags to offer while a tag is typed (the tag
// boxes' suggestion list, components/tag-combobox.tsx), from the list the
// page has already loaded: nothing here reads D1.
//
// Names are compared folded (foldTag): case, full/half width (NFKC),
// hiragana/katakana and spaces/punctuation (・ - _ …) do not count. Ranked:
// the same name, then a prefix, then anywhere inside, then a small typo
// (more allowed the longer what is typed). Within a rank the closer first
// (spelled exactly as typed; found nearer the start; fewer typos), then
// the more used, then the shorter.

export type Match = "same" | "prefix" | "contains" | "typo";

export type Suggestion<T> = T & { match: Match };

const RANK: Record<Match, number> = {
  same: 0,
  prefix: 1,
  contains: 2,
  typo: 3,
};

const toHiragana = (s: string) =>
  s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** A name as compared: see the top of this file. */
export const foldTag = (name: string): string => {
  const base = toHiragana(name.normalize("NFKC").toLowerCase());
  const bare = base.replace(/[\s\p{P}]/gu, "");
  // A name of only separators is compared as it is.
  return bare === "" ? base.trim() : bare;
};

/** Typos allowed for what is typed (in characters, folded). */
const allowedTypos = (length: number) =>
  length <= 2 ? 0 : length <= 5 ? 1 : 2;

/**
 * Edits (insert, delete, change, swap two neighbors) from `q` to the
 * closest start of `t` (all of it included), or more than `max`.
 */
const typos = (q: string[], t: string[], max: number): number => {
  // Optimal string alignment, the last row's minimum: `t` may go on.
  let prev2: number[] = [];
  let prev = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= q.length; i++) {
    const row = [i];
    let rowMin = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = q[i - 1] === t[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && q[i - 1] === t[j - 2] && q[i - 2] === t[j - 1]) {
        d = Math.min(d, prev2[j - 2] + 1);
      }
      row.push(d);
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return Math.min(...prev);
};

/**
 * The site's tag that what is typed folds to (foldTag), if any: the one
 * spelled exactly as typed first.
 */
export const sameTag = <T extends { name: string }>(
  typed: string,
  tags: readonly T[],
): T | undefined => {
  const raw = typed.trim();
  if (raw === "") return undefined;
  const q = foldTag(raw);
  return (
    tags.find((t) => t.name === raw) ?? tags.find((t) => foldTag(t.name) === q)
  );
};

/** The site's tags to offer for what is typed, best first. */
export const suggestTags = <T extends { name: string; count?: number }>(
  typed: string,
  tags: readonly T[],
  { skip = [], limit = 8 }: { skip?: readonly string[]; limit?: number } = {},
): Suggestion<T>[] => {
  if (typed.trim() === "") return [];
  const q = foldTag(typed);
  const qChars = Array.from(q);
  const max = allowedTypos(qChars.length);
  const found: { tag: T; match: Match; order: number; folded: string }[] = [];
  for (const tag of tags) {
    if (skip.includes(tag.name)) continue;
    const folded = foldTag(tag.name);
    let match: Match | null = null;
    let order = 0;
    if (folded === q) {
      match = "same";
      order = tag.name === typed.trim() ? 0 : 1;
    } else if (folded.startsWith(q)) match = "prefix";
    else if (folded.includes(q)) {
      match = "contains";
      order = folded.indexOf(q);
    } else if (max > 0) {
      const d = typos(qChars, Array.from(folded), max);
      if (d <= max) {
        match = "typo";
        order = d;
      }
    }
    if (match) found.push({ tag, match, order, folded });
  }
  found.sort(
    (a, b) =>
      RANK[a.match] - RANK[b.match] ||
      a.order - b.order ||
      (b.tag.count ?? 0) - (a.tag.count ?? 0) ||
      a.folded.length - b.folded.length ||
      a.tag.name.localeCompare(b.tag.name),
  );
  return found.slice(0, limit).map((f) => ({ ...f.tag, match: f.match }));
};
