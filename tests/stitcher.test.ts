import { describe, it, expect } from "vitest";
import { TableStitcher } from "../src/stitcher/table-stitcher.js";
import type { ExtractedTable } from "../src/core/types.js";

describe("TableStitcher", () => {
  it("merges tables that continue across pages", () => {
    const t1: ExtractedTable = {
      pageIndex: 1,
      header: ["Item", "Qty", "Price"],
      rows: [
        ["A", 1, 100],
        ["B", 2, 200],
      ],
      bbox: [0.1, 0.1, 0.5, 0.9],
    };
    const t2: ExtractedTable = {
      pageIndex: 2,
      header: ["Item", "Qty", "Price"],
      rows: [
        ["Item", "Qty", "Price"], // repeated header
        ["C", 1, 150],
        ["D", 3, 300],
      ],
      bbox: [0.1, 0.1, 0.5, 0.9],
    };

    const stitcher = new TableStitcher();
    const merged = stitcher.stitch([t1, t2]);

    expect(merged).toHaveLength(1);
    expect(merged[0]?.rows).toHaveLength(4);
    expect(merged[0]?.header).toEqual(["Item", "Qty", "Price"]);
    expect(merged[0]?.rows[2]).toEqual(["C", 1, 150]);
  });

  it("does not merge tables with different column counts", () => {
    const t1: ExtractedTable = {
      pageIndex: 1,
      header: ["A", "B"],
      rows: [[1, 2]],
      bbox: [0, 0, 0.5, 1],
    };
    const t2: ExtractedTable = {
      pageIndex: 2,
      header: ["A", "B", "C"],
      rows: [[3, 4, 5]],
      bbox: [0, 0, 0.5, 1],
    };

    const stitcher = new TableStitcher();
    const merged = stitcher.stitch([t1, t2]);

    expect(merged).toHaveLength(2);
  });

  it("does not merge tables with low horizontal overlap", () => {
    const t1: ExtractedTable = {
      pageIndex: 1,
      header: ["A", "B"],
      rows: [[1, 2]],
      bbox: [0, 0, 0.5, 0.4],
    };
    const t2: ExtractedTable = {
      pageIndex: 2,
      header: ["A", "B"],
      rows: [[3, 4]],
      bbox: [0.6, 0, 0.5, 1],
    };

    const stitcher = new TableStitcher();
    const merged = stitcher.stitch([t1, t2]);

    expect(merged).toHaveLength(2);
  });

  it("preserves rowspan/colspan metadata when present", () => {
    const t1: ExtractedTable = {
      pageIndex: 1,
      header: ["A", "B"],
      rows: [[1, 2]],
      bbox: [0, 0, 0.5, 1],
      spans: [[{ rowspan: 2 }, undefined]],
    };
    const t2: ExtractedTable = {
      pageIndex: 2,
      header: ["A", "B"],
      rows: [[3, 4]],
      bbox: [0, 0, 0.5, 1],
      spans: [[undefined, { colspan: 2 }]],
    };

    const stitcher = new TableStitcher();
    const merged = stitcher.stitch([t1, t2]);

    expect(merged[0]?.spans).toHaveLength(2);
  });
});
