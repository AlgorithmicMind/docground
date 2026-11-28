import type { NormalizedBBox } from "../grounding/bbox.js";

export interface PageImage {
  /** MIME type such as `image/png` or `image/jpeg`. */
  mimeType: string;
  /** Base64-encoded image bytes (without data URI prefix). */
  base64: string;
  /** Page width in pixels, used to normalize bboxes. */
  width: number;
  /** Page height in pixels. */
  height: number;
}

export interface ExtractionParams {
  /** Pages/images to send to the model. */
  images: PageImage[];
  /** Optional system-level instructions separated from untrusted document content. */
  systemInstruction?: string;
  /** User prompt describing the extraction task. */
  prompt: string;
  /** JSON Schema (or provider-specific native schema) the model must follow. */
  schema?: Record<string, unknown>;
  /** Desired MIME type of the response. Defaults to `application/json`. */
  responseMimeType?: string;
  /** Optional maximum output tokens. */
  maxTokens?: number;
  /** Temperature / creativity. */
  temperature?: number;
  /** Seed for deterministic sampling. */
  seed?: number;
}

export interface RawVLMResponse {
  /** Parsed raw JSON or text returned by the model. */
  text: string;
  /** Optional full provider-specific response object. */
  raw: unknown;
}

export interface VLMProvider {
  readonly name: string;
  extract(params: ExtractionParams): Promise<RawVLMResponse>;
}

export interface GroundedField {
  field: string;
  value: unknown;
  pageIndex: number;
  bbox: NormalizedBBox;
  confidence?: number;
}
