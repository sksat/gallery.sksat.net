/**
 * Where a key moves the active option of a list of `length` options from
 * `index` (-1: none yet), as a native select's list does: the arrows step
 * and stop at the ends, Home/End and PageUp/PageDown go to them. null for
 * any other key.
 */
export const listboxStep = (
  key: string,
  index: number,
  length: number,
): number | null => {
  if (length === 0) return null;
  const last = length - 1;
  switch (key) {
    case "ArrowDown":
      return index < 0 ? 0 : Math.min(index + 1, last);
    case "ArrowUp":
      return index < 0 ? last : Math.max(index - 1, 0);
    case "Home":
    case "PageUp":
      return 0;
    case "End":
    case "PageDown":
      return last;
    default:
      return null;
  }
};
