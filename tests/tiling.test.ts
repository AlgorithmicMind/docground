import { describe, it, expect, beforeAll } from "vitest";
import { planTiling, remapTileBoxes, type Tile } from "../src/tiling/tiler.js";
import { cropTile, getImageMetadata } from "../src/tiling/cutter.js";
import { createBlankImage } from "./fixtures.js";

describe("tiling", () => {
  let largeImage: Awaited<ReturnType<typeof createBlankImage>>;

  beforeAll(async () => {
    largeImage = await createBlankImage(2000, 2000);
  });

  describe("planTiling", () => {
    it("returns a single tile when the page fits within limits", () => {
      const plan = planTiling(0, { width: 800, height: 600 }, { maxTileWidth: 1024, maxTileHeight: 1024, overlap: 0.15 });
      expect(plan.tiles).toHaveLength(1);
      expect(plan.tiles[0]?.bbox).toEqual([0, 0, 1, 1]);
    });

    it("produces a grid with overlap when the page exceeds tile limits", () => {
      const plan = planTiling(0, { width: 2000, height: 2000 }, {
        maxTileWidth: 1024,
        maxTileHeight: 1024,
        overlap: 0.2,
      });

      expect(plan.tiles.length).toBeGreaterThan(1);
      expect(plan.tiles.every((t) => t.bbox[0] >= 0 && t.bbox[3] <= 1)).toBe(true);
    });

    it("tiles overlap by the configured ratio", () => {
      const plan = planTiling(0, { width: 2000, height: 1000 }, {
        maxTileWidth: 1200,
        maxTileHeight: 1200,
        overlap: 0.25,
      });

      expect(plan.tiles.length).toBeGreaterThanOrEqual(2);
      const first = plan.tiles[0]!;
      const second = plan.tiles.find((t) => t.col === 1 && t.row === 0);
      expect(second).toBeDefined();
      // The second tile should start before the first tile ends.
      expect(second!.bbox[1]).toBeLessThan(first.bbox[3]);
    });
  });

  describe("remapTileBoxes", () => {
    it("remaps local bboxes back to page-normalized space", () => {
      const tile: Tile = {
        pageIndex: 0,
        bbox: [0.1, 0.1, 0.6, 0.6],
        localBox: [0, 0, 1, 1],
        row: 0,
        col: 0,
        rows: 1,
        cols: 1,
      };
      const localBoxes: [number, number, number, number][] = [
        [0, 0, 0.5, 0.5],
      ];
      const remapped = remapTileBoxes(localBoxes, tile);

      expect(remapped[0]).toEqual([
        0.1,
        0.1,
        0.35,
        0.35,
      ]);
    });
  });

  describe("cropTile", () => {
    it("crops a tile from the full image with correct dimensions", async () => {
      const metadata = await getImageMetadata(largeImage);
      expect(metadata.width).toBe(2000);
      expect(metadata.height).toBe(2000);

      const plan = planTiling(0, { width: 2000, height: 2000 }, {
        maxTileWidth: 1024,
        maxTileHeight: 1024,
        overlap: 0.2,
      });

      const firstTile = plan.tiles[0]!;
      const cropped = await cropTile(
        {
          mimeType: largeImage.mimeType,
          base64: largeImage.base64,
          width: 2000,
          height: 2000,
        },
        firstTile
      );

      expect(cropped.width).toBeLessThanOrEqual(1024);
      expect(cropped.height).toBeLessThanOrEqual(1024);
      expect(cropped.base64).toBeTruthy();
    });
  });
});
