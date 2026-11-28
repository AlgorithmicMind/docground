import type { TileOptions } from "../core/types.js";
import type { NormalizedBBox } from "../grounding/bbox.js";

export interface Tile {
  pageIndex: number;
  /** Bounding box in normalized page coordinates [ymin, xmin, ymax, xmax]. */
  bbox: NormalizedBBox;
  /** Always [0, 0, 1, 1] representing the local tile space. */
  localBox: NormalizedBBox;
  row: number;
  col: number;
  rows: number;
  cols: number;
}

export interface TilingPlan {
  pageIndex: number;
  pageWidth: number;
  pageHeight: number;
  tiles: Tile[];
}

const DEFAULT_TILE_WIDTH = 1536;
const DEFAULT_TILE_HEIGHT = 1536;
const DEFAULT_OVERLAP = 0.15;
const DEFAULT_MAX_TILES = 64;

function withDefaults(options?: TileOptions): Required<TileOptions> {
  return {
    maxTileWidth: options?.maxTileWidth ?? DEFAULT_TILE_WIDTH,
    maxTileHeight: options?.maxTileHeight ?? DEFAULT_TILE_HEIGHT,
    overlap: options?.overlap ?? DEFAULT_OVERLAP,
    minPixels: options?.minPixels ?? 1,
    maxPixels: options?.maxPixels ?? 2_000_000,
    maxTiles: options?.maxTiles ?? DEFAULT_MAX_TILES,
  };
}

function validateTilingInputs(
  pageSize: { width: number; height: number },
  opts: Required<TileOptions>
): void {
  if (
    !Number.isFinite(pageSize.width) ||
    !Number.isFinite(pageSize.height) ||
    pageSize.width <= 0 ||
    pageSize.height <= 0
  ) {
    throw new RangeError("pageSize.width and pageSize.height must be positive finite numbers.");
  }
  if (!Number.isFinite(opts.maxTileWidth) || opts.maxTileWidth < 1) {
    throw new RangeError("maxTileWidth must be a finite number >= 1.");
  }
  if (!Number.isFinite(opts.maxTileHeight) || opts.maxTileHeight < 1) {
    throw new RangeError("maxTileHeight must be a finite number >= 1.");
  }
  if (!Number.isFinite(opts.overlap) || opts.overlap < 0 || opts.overlap >= 1) {
    throw new RangeError("overlap must be a finite number in [0, 1).");
  }
  if (!Number.isFinite(opts.maxTiles) || opts.maxTiles < 1) {
    throw new RangeError("maxTiles must be a finite number >= 1.");
  }
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/**
 * Plan a tile grid for a single page.
 *
 * If the page fits within a single tile (respecting maxTileWidth/Height)
 * the returned plan contains exactly one tile covering the whole page.
 */
export function planTiling(
  pageIndex: number,
  pageSize: { width: number; height: number },
  options?: TileOptions
): TilingPlan {
  const opts = withDefaults(options);
  validateTilingInputs(pageSize, opts);

  const tileW = Math.min(pageSize.width, opts.maxTileWidth);
  const tileH = Math.min(pageSize.height, opts.maxTileHeight);

  const stepW = Math.max(1, Math.floor(tileW * (1 - opts.overlap)));
  const stepH = Math.max(1, Math.floor(tileH * (1 - opts.overlap)));

  const cols = pageSize.width > tileW ? Math.ceil((pageSize.width - tileW) / stepW) + 1 : 1;
  const rows = pageSize.height > tileH ? Math.ceil((pageSize.height - tileH) / stepH) + 1 : 1;

  if (rows * cols > opts.maxTiles) {
    throw new RangeError(
      `Tiling grid requires ${rows * cols} tiles, exceeding maxTiles limit of ${opts.maxTiles}.`
    );
  }

  const tiles: Tile[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const left = clamp(col * stepW, 0, pageSize.width - tileW);
      const top = clamp(row * stepH, 0, pageSize.height - tileH);

      const right = Math.min(pageSize.width, left + tileW);
      const bottom = Math.min(pageSize.height, top + tileH);

      const bbox: NormalizedBBox = [
        top / pageSize.height,
        left / pageSize.width,
        bottom / pageSize.height,
        right / pageSize.width,
      ];

      tiles.push({
        pageIndex,
        bbox,
        localBox: [0, 0, 1, 1],
        row,
        col,
        rows,
        cols,
      });
    }
  }

  return {
    pageIndex,
    pageWidth: pageSize.width,
    pageHeight: pageSize.height,
    tiles,
  };
}

/**
 * Convert boxes from a tile's local [0,1] space back to page-normalized space.
 */
export function remapTileBoxes(
  localBoxes: NormalizedBBox[],
  tile: Tile
): NormalizedBBox[] {
  const [tYmin, tXmin, tYmax, tXmax] = tile.bbox;
  const h = tYmax - tYmin;
  const w = tXmax - tXmin;

  return localBoxes.map((b) => [
    tYmin + b[0] * h,
    tXmin + b[1] * w,
    tYmin + b[2] * h,
    tXmin + b[3] * w,
  ]);
}

/**
 * Estimate whether a page needs tiling based on its pixel dimensions.
 */
export function needsTiling(
  pageSize: { width: number; height: number },
  options?: TileOptions
): boolean {
  const opts = withDefaults(options);
  return pageSize.width > opts.maxTileWidth || pageSize.height > opts.maxTileHeight;
}
