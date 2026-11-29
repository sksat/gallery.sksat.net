import { describe, expect, it } from "vitest";
import { listboxStep } from "./listbox";

describe("listboxStep", () => {
  it("moves down and up, stopping at the ends", () => {
    expect(listboxStep("ArrowDown", 0, 3)).toBe(1);
    expect(listboxStep("ArrowDown", 2, 3)).toBe(2);
    expect(listboxStep("ArrowUp", 1, 3)).toBe(0);
    expect(listboxStep("ArrowUp", 0, 3)).toBe(0);
  });

  it("jumps to the first and the last", () => {
    expect(listboxStep("Home", 2, 3)).toBe(0);
    expect(listboxStep("End", 0, 3)).toBe(2);
    expect(listboxStep("PageUp", 2, 3)).toBe(0);
    expect(listboxStep("PageDown", 0, 3)).toBe(2);
  });

  it("starts from the ends when nothing is active", () => {
    expect(listboxStep("ArrowDown", -1, 3)).toBe(0);
    expect(listboxStep("ArrowUp", -1, 3)).toBe(2);
  });

  it("ignores other keys and empty lists", () => {
    expect(listboxStep("a", 1, 3)).toBeNull();
    expect(listboxStep("Enter", 1, 3)).toBeNull();
    expect(listboxStep("ArrowDown", -1, 0)).toBeNull();
  });
});
