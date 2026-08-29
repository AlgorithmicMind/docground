import { describe, it, expect } from "vitest";
import {
  normalizeBBox,
  denormalizeBBox,
  iou,
  mergeBoxes,
  type PointBox,
  type PageSize,
  type NormalizedBBox,
} from "../src/grounding/bbox.js";

describe("bbox grounding", () => {
  const pageSize: PageSize = { width: 800, height: 1200 };

  describe("normalizeBBox / denormalizeBBox", () => {
    it("normalizes absolute pixel coordinates to [ymin, xmin, ymax, xmax]", () => {
      const box: PointBox = { x1: 200, y1: 300, x2: 400, y2: 600 };
      const normalized = normalizeBBox(box, pageSize);

      expect(normalized).toEqual([
        300 / 1200,
        200 / 800,
        600 / 1200,
        400 / 800,
      ]);
    });

    it("round-trips through denormalize", () => {
      const box: PointBox = { x1: 100, y1: 150, x2: 300, y2: 450 };
      const normalized = normalizeBBox(box, pageSize);
      const denormalized = denormalizeBBox(normalized, pageSize);

      expect(denormalized.x1).toBeCloseTo(box.x1);
      expect(denormalized.y1).toBeCloseTo(box.y1);
      expect(denormalized.x2).toBeCloseTo(box.x2);
      expect(denormalized.y2).toBeCloseTo(box.y2);
    });

    it("normalizes inverted absolute boxes", () => {
      const box: PointBox = { x1: 400, y1: 600, x2: 200, y2: 300 };
      const normalized = normalizeBBox(box, pageSize);

      expect(normalized).toEqual([
        300 / 1200,
        200 / 800,
        600 / 1200,
        400 / 800,
      ]);
    });
  });

  describe("iou", () => {
    it("returns 1.0 for identical boxes", () => {
      const a: NormalizedBBox = [0.1, 0.1, 0.5, 0.5];
      const b: NormalizedBBox = [0.1, 0.1, 0.5, 0.5];
      expect(iou(a, b)).toBe(1);
    });

    it("returns 0.0 for non-overlapping boxes", () => {
      const a: NormalizedBBox = [0, 0, 0.2, 0.2];
      const b: NormalizedBBox = [0.3, 0.3, 0.5, 0.5];
      expect(iou(a, b)).toBe(0);
    });

    it("returns the correct overlap ratio for partial overlap", () => {
      const a: NormalizedBBox = [0, 0, 0.5, 0.5];
      const b: NormalizedBBox = [0.25, 0.25, 0.75, 0.75];
      // Intersection area: 0.25 * 0.25 = 0.0625
      // Union area: 0.25 + 0.25 - 0.0625 = 0.4375
      // IoU: 0.0625 / 0.4375 ≈ 0.1428
      expect(iou(a, b)).toBeCloseTo(0.0625 / 0.4375, 4);
    });
  });

  describe("mergeBoxes", () => {
    it("merges two overlapping boxes", () => {
      // Box b is almost fully inside a, producing a high IoU (>0.5).
      const a: NormalizedBBox = [0, 0, 0.5, 0.5];
      const b: NormalizedBBox = [0.1, 0.1, 0.5, 0.5];
      const merged = mergeBoxes([a, b], 0.5);

      expect(merged).toHaveLength(1);
      expect(merged[0]).toEqual([0, 0, 0.5, 0.5]);
    });

    it("does not merge boxes below the IoU threshold", () => {
      const a: NormalizedBBox = [0, 0, 0.1, 0.1];
      const b: NormalizedBBox = [0.2, 0.2, 0.3, 0.3];
      const merged = mergeBoxes([a, b], 0.5);

      expect(merged).toHaveLength(2);
    });

    it("chains merges across multiple boxes", () => {
      // Three boxes with high mutual overlap (>0.5 IoU) that should collapse into one.
      const a: NormalizedBBox = [0, 0, 0.5, 0.5];
      const b: NormalizedBBox = [0, 0, 0.45, 0.45];
      const c: NormalizedBBox = [0.05, 0.05, 0.5, 0.5];

      const merged = mergeBoxes([a, b, c], 0.5);

      expect(merged).toHaveLength(1);
      expect(merged[0]).toEqual([0, 0, 0.5, 0.5]);
    });
  });
});
