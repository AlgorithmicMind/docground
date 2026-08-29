/**
 * A normalized bounding box in the form `[ymin, xmin, ymax, xmax]`
 * where each value is in the range [0, 1] relative to the page dimensions.
 */
export type NormalizedBBox = [ymin: number, xmin: number, ymax: number, xmax: number];

export interface PointBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PageSize {
  width: number;
  height: number;
}

export interface GroundedEntity<T = unknown> {
  value: T;
  pageIndex: number;
  bbox: NormalizedBBox;
  confidence?: number;
  source: "vlm" | "ocr" | "anchor";
}

function validBox(b: NormalizedBBox): boolean {
  return (
    Number.isFinite(b[0]) &&
    Number.isFinite(b[1]) &&
    Number.isFinite(b[2]) &&
    Number.isFinite(b[3]) &&
    b[0] <= b[2] &&
    b[1] <= b[3]
  );
}

function safeBox(b: NormalizedBBox): NormalizedBBox {
  return [
    Math.min(b[0], b[2]),
    Math.min(b[1], b[3]),
    Math.max(b[0], b[2]),
    Math.max(b[1], b[3]),
  ];
}

/**
 * Convert absolute pixel coordinates into a normalized [ymin, xmin, ymax, xmax] box.
 */
export function normalizeBBox(box: PointBox, pageSize: PageSize): NormalizedBBox {
  const minX = Math.min(box.x1, box.x2);
  const maxX = Math.max(box.x1, box.x2);
  const minY = Math.min(box.y1, box.y2);
  const maxY = Math.max(box.y1, box.y2);

  return [
    minY / pageSize.height,
    minX / pageSize.width,
    maxY / pageSize.height,
    maxX / pageSize.width,
  ];
}

/**
 * Convert a normalized box back to absolute pixel coordinates.
 */
export function denormalizeBBox(bbox: NormalizedBBox, pageSize: PageSize): PointBox {
  const [ymin, xmin, ymax, xmax] = safeBox(bbox);
  return {
    x1: xmin * pageSize.width,
    y1: ymin * pageSize.height,
    x2: xmax * pageSize.width,
    y2: ymax * pageSize.height,
  };
}

/**
 * Compute the Intersection over Union (IoU) of two normalized boxes.
 * Returns a value in [0, 1].
 */
export function iou(a: NormalizedBBox, b: NormalizedBBox): number {
  const aBox = safeBox(a);
  const bBox = safeBox(b);

  if (!validBox(aBox) || !validBox(bBox)) return 0;

  const ymin = Math.max(aBox[0], bBox[0]);
  const xmin = Math.max(aBox[1], bBox[1]);
  const ymax = Math.min(aBox[2], bBox[2]);
  const xmax = Math.min(aBox[3], bBox[3]);

  const interWidth = xmax - xmin;
  const interHeight = ymax - ymin;
  if (interWidth <= 0 || interHeight <= 0) return 0;

  const interArea = interWidth * interHeight;
  const aArea = (aBox[2] - aBox[0]) * (aBox[3] - aBox[1]);
  const bArea = (bBox[2] - bBox[0]) * (bBox[3] - bBox[1]);
  const unionArea = aArea + bArea - interArea;

  return unionArea === 0 ? 0 : interArea / unionArea;
}

/**
 * Greedily merge overlapping boxes whose IoU is at least `iouThreshold`.
 */
export function mergeBoxes(
  boxes: NormalizedBBox[],
  iouThreshold = 0.5
): NormalizedBBox[] {
  if (boxes.length === 0) return [];

  const working = boxes.map(safeBox);
  let changed = true;

  while (changed) {
    changed = false;
    for (let i = 0; i < working.length; i++) {
      for (let j = i + 1; j < working.length; j++) {
        if (iou(working[i], working[j]) >= iouThreshold) {
          const merged: NormalizedBBox = [
            Math.min(working[i][0], working[j][0]),
            Math.min(working[i][1], working[j][1]),
            Math.max(working[i][2], working[j][2]),
            Math.max(working[i][3], working[j][3]),
          ];
          working.splice(j, 1);
          working[i] = merged;
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }

  return working;
}
