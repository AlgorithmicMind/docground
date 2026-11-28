import type { ExtractedTable } from "../core/types.js";
import type { NormalizedBBox } from "../grounding/bbox.js";

export interface TableStitcherOptions {
  /** Max column count difference accepted between adjacent tables. */
  columnCountTolerance?: number;
  /** Minimum Jaccard index for header sets to consider a continuation. */
  headerSimilarityThreshold?: number;
  /** Minimum horizontal overlap ratio of the tables. */
  horizontalOverlapThreshold?: number;
  /** If true, drop repeated header rows that appear at page boundaries. */
  skipRepeatedHeaders?: boolean;
}

function normalizeHeader(h: string[]): string[] {
  return h.map((s) => s.trim().toLowerCase()).filter(Boolean);
}

function headerSimilarity(a: string[], b: string[]): number {
  const na = normalizeHeader(a);
  const nb = normalizeHeader(b);
  if (na.length === 0 && nb.length === 0) return 1;
  const union = new Set([...na, ...nb]);
  const intersection = na.filter((s) => nb.includes(s));
  return union.size === 0 ? 0 : intersection.length / union.size;
}

function tableColCount(table: ExtractedTable): number {
  if (table.header && table.header.length > 0) return table.header.length;
  return table.rows.reduce((max, row) => Math.max(max, row.length), 0);
}

function horizontalOverlap(a: NormalizedBBox, b: NormalizedBBox): number {
  const aXmin = a[1];
  const aXmax = a[3];
  const bXmin = b[1];
  const bXmax = b[3];
  const interMin = Math.max(aXmin, bXmin);
  const interMax = Math.min(aXmax, bXmax);
  if (interMax <= interMin) return 0;
  const unionMin = Math.min(aXmin, bXmin);
  const unionMax = Math.max(aXmax, bXmax);
  const union = unionMax - unionMin;
  return union === 0 ? 0 : (interMax - interMin) / union;
}

function mergeBboxes(a: NormalizedBBox, b: NormalizedBBox): NormalizedBBox {
  return [
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.max(a[2], b[2]),
    Math.max(a[3], b[3]),
  ];
}

function rowsEqual(a: unknown[], b: unknown[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

function normalizeRow(row: unknown[]): string[] {
  return row.map((v) => String(v).trim().toLowerCase()).filter((s) => s !== "");
}

export class TableStitcher {
  private opts: Required<TableStitcherOptions>;

  constructor(options: TableStitcherOptions = {}) {
    this.opts = {
      columnCountTolerance: options.columnCountTolerance ?? 0,
      headerSimilarityThreshold: options.headerSimilarityThreshold ?? 0.6,
      horizontalOverlapThreshold: options.horizontalOverlapThreshold ?? 0.6,
      skipRepeatedHeaders: options.skipRepeatedHeaders ?? true,
    };
  }

  canMerge(prev: ExtractedTable, next: ExtractedTable): boolean {
    const prevCols = tableColCount(prev);
    const nextCols = tableColCount(next);
    if (Math.abs(prevCols - nextCols) > this.opts.columnCountTolerance) {
      return false;
    }

    const hSim =
      prev.header && next.header
        ? headerSimilarity(prev.header, next.header)
        : 1;

    if (hSim < this.opts.headerSimilarityThreshold) {
      return false;
    }

    if (horizontalOverlap(prev.bbox, next.bbox) < this.opts.horizontalOverlapThreshold) {
      return false;
    }

    return true;
  }

  stitch(tables: ExtractedTable[]): ExtractedTable[] {
    if (!Array.isArray(tables) || tables.length === 0) return [];

    const sorted = [...tables].sort((a, b) => a.pageIndex - b.pageIndex);
    const first = sorted[0]!;
    const groups: ExtractedTable[][] = [];
    let current: ExtractedTable[] = [first];

    for (let i = 1; i < sorted.length; i++) {
      const prev = current[current.length - 1]!;
      const next = sorted[i]!;
      if (this.canMerge(prev, next)) {
        current.push(next);
      } else {
        groups.push(current);
        current = [next];
      }
    }
    groups.push(current);

    return groups.map((group) => this.mergeGroup(group));
  }

  private mergeGroup(group: ExtractedTable[]): ExtractedTable {
    const first = group[0]!;
    const merged: ExtractedTable = {
      pageIndex: first.pageIndex,
      header: first.header ? [...first.header] : undefined,
      rows: [],
      bbox: [...first.bbox],
      html: undefined,
      spans: undefined,
    };

    for (const table of group) {
      let rows = table.rows;

      if (
        this.opts.skipRepeatedHeaders &&
        merged.header &&
        table.header &&
        rows.length > 0
      ) {
        const firstRow = rows[0] as unknown[];
        if (rowsEqual(normalizeRow(firstRow), normalizeHeader(merged.header))) {
          // First data row of this table is the repeated header; skip it.
          rows = rows.slice(1);
        }
      }

      // Merge spans if present.
      if (table.spans) {
        merged.spans = merged.spans ?? [];
        merged.spans.push(...table.spans);
      }

      merged.rows.push(...rows);
      merged.bbox = mergeBboxes(merged.bbox, table.bbox);
      if (table.html) {
        merged.html = merged.html ? `${merged.html}\n${table.html}` : table.html;
      }
    }

    return merged;
  }
}
