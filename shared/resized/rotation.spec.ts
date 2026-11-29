import { describe, expect, it } from "vitest";
import { isRotation, rotateBy, rotatedSize, rotationOf } from "./rotation";

describe("rotation", () => {
  it("knows the four quarter turns only", () => {
    expect([0, 90, 180, 270].every(isRotation)).toBe(true);
    expect(isRotation(45)).toBe(false);
    expect(isRotation("90")).toBe(false);
    expect(rotationOf(null)).toBe(0);
    expect(rotationOf(360)).toBe(0);
    expect(rotationOf(270)).toBe(270);
  });

  it("turns either way and wraps", () => {
    expect(rotateBy(0, 90)).toBe(90);
    expect(rotateBy(270, 90)).toBe(0);
    expect(rotateBy(0, -90)).toBe(270);
    expect(rotateBy(90, -90)).toBe(0);
    expect(rotateBy(90, 180)).toBe(270);
  });

  it("swaps the size at a quarter turn", () => {
    expect(rotatedSize(4000, 3000, 0)).toEqual({ width: 4000, height: 3000 });
    expect(rotatedSize(4000, 3000, 90)).toEqual({ width: 3000, height: 4000 });
    expect(rotatedSize(4000, 3000, 180)).toEqual({ width: 4000, height: 3000 });
    expect(rotatedSize(4000, 3000, 270)).toEqual({ width: 3000, height: 4000 });
    expect(rotatedSize(null, null, 90)).toEqual({ width: null, height: null });
  });
});
