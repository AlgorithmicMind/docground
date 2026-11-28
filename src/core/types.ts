import type { NormalizedBBox } from "../grounding/bbox.js";
import type { GroundedField, PageImage, VLMProvider } from "../providers/types.js";
import type { InvariantReport } from "../validators/invariants.js";

export interface ExtractedTable {
  pageIndex: number;
  rows: unknown[][];
  header?: string[];
  bbox: NormalizedBBox;
  /**
   * Raw HTML representation returned by the VLM, if any.
   * SECURITY WARNING: This string originates from untrusted model output and
   * MUST be sanitized (e.g. with DOMPurify) before rendering in a browser DOM.
   */
  html?: string;
  /** Optional per-cell metadata (colspan/rowspan). */
  spans?: Array<Array<{ rowspan?: number; colspan?: number } | undefined>>;
}

export interface FieldResult {
  value: unknown;
  confidence: number;
  pageIndex?: number;
  bbox?: NormalizedBBox;
}

export interface ExtractionProvenance {
  provider: string;
  model: string;
  durationMs: number;
  tilesUsed: number;
  repairs: number;
}

export interface ExtractionResult<T = unknown> {
  /** Typed extraction payload. */
  data: T;
  /** Global confidence score in [0, 1]. */
  confidence: number;
  /** Per-field confidence and grounding (best available). */
  fields: Record<string, FieldResult>;
  /** Extracted and optionally stitched tables. */
  tables: ExtractedTable[];
  /** Visual grounding records for all detected fields. */
  groundings: GroundedField[];
  /** Invariant check report when `prove: true` is used. */
  invariants?: InvariantReport;
  provenance: ExtractionProvenance;
}

export interface TileOptions {
  /** Maximum tile width in pixels (default 1536). */
  maxTileWidth?: number;
  /** Maximum tile height in pixels (default 1536). */
  maxTileHeight?: number;
  /** Overlap ratio between tiles in [0, 1) (default 0.15). */
  overlap?: number;
  /** Minimum number of pixels per tile. */
  minPixels?: number;
  /** Maximum number of pixels per tile. */
  maxPixels?: number;
  /** Maximum total tiles generated per page (default 64). */
  maxTiles?: number;
}

export interface ExtractionOptions {
  /** Provider to use; defaults to env-variable resolution. */
  provider?: "gemini" | "openai" | "anthropic" | "custom";
  /** Model id; falls back to provider default. */
  model?: string;
  /** API key or falls back to environment variables. */
  apiKey?: string;
  /** Base URL override for OpenAI-compatible endpoints (HTTPS required unless allowInsecureBaseUrl is true for loopback). */
  baseUrl?: string;
  /** Allow `http://` baseUrl ONLY for loopback hosts (`localhost`, `127.0.0.1`, `::1`). */
  allowInsecureBaseUrl?: boolean;
  /** Custom VLM provider callable. */
  customVLM?: VLMProvider;
  /** Tiling behaviour: `auto`, `off`, or explicit options. */
  tiling?: "auto" | "off" | TileOptions;
  /** Run invariant checks. */
  prove?: boolean;
  /** Custom invariant checks. */
  invariants?: Array<{ id: string; expression: string; tolerance?: number }>;
  /** Re-invoke the VLM with the discrepancy report when invariants fail. */
  autoRepair?: boolean;
  /** Max output tokens. */
  maxTokens?: number;
  /** Sampling temperature. */
  temperature?: number;
  /** Deterministic seed. */
  seed?: number;
  /** Prompt override. */
  prompt?: string;
  /**
   * Whether string inputs may be resolved as local filesystem paths.
   * Set to `false` when passing untrusted user input (default `true`).
   */
  allowFilePaths?: boolean;
  /**
   * Optional directory sandbox for file path inputs; resolved paths outside
   * this directory are rejected.
   */
  allowedBaseDir?: string;
  /** Maximum allowed input payload size in bytes (default 25 MiB). */
  maxInputBytes?: number;
  /** Include raw VLM payload previews in error messages (default `false`). */
  debug?: boolean;
  /** Optional progress callback. */
  onProgress?: (p: { step: string; page: number; tile?: number }) => void;
}

export interface IngestedPage {
  index: number;
  image: PageImage;
  size: { width: number; height: number };
}
