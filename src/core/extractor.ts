import { z } from "zod";
import { promises as fs } from "fs";
import { resolveProvider, type ProviderFactoryConfig } from "../providers/factory.js";
import type { VLMProvider, PageImage, RawVLMResponse } from "../providers/types.js";
import type { GroundedField } from "../providers/types.js";
import {
  type ExtractionOptions,
  type ExtractionResult,
  type ExtractedTable,
  type FieldResult,
  type IngestedPage,
  type TileOptions,
} from "./types.js";
import { compileZodToJsonSchema } from "../compiler/zod-compiler.js";
import { planTiling, needsTiling } from "../tiling/tiler.js";
import { cropTile, getImageMetadata } from "../tiling/cutter.js";
import { TableStitcher } from "../stitcher/table-stitcher.js";
import { InvariantEngine, type InvariantReport } from "../validators/invariants.js";

export interface ExtractorConfig extends ProviderFactoryConfig {}

/** Thrown for user-facing, actionable errors (missing keys, bad input, etc.). */
export class DocGroundError extends Error {
  declare cause?: Error;
  constructor(message: string, cause?: Error) {
    super(message);
    this.name = "DocGroundError";
    this.cause = cause;
  }
}

function toBase64String(buffer: Buffer): string {
  return buffer.toString("base64");
}

const SUPPORTED_IMAGE_MIMES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const SUPPORTED_MIME_TYPES = ["application/pdf", ...SUPPORTED_IMAGE_MIMES];

function detectMimeType(buffer: Buffer): string {
  if (buffer.length === 0) {
    throw new DocGroundError("Input buffer is empty.");
  }
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
    return "application/pdf";
  }
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return "image/png";
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    return "image/jpeg";
  }
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
    return "image/gif";
  }
  if (buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46) {
    return "image/webp";
  }
  const preview = buffer.slice(0, 8).toString("hex").toUpperCase();
  throw new DocGroundError(
    `Unsupported input format (magic bytes: ${preview}). ` +
      `Supported inputs are PDF, PNG, JPEG, GIF and WebP.`
  );
}

const A4_PAGE_SIZE = { width: 595, height: 842 };

function isDocumentImage(mimeType: string): boolean {
  return mimeType === "application/pdf";
}

function decodeBase64(value: string): Buffer {
  const normalized = value.replace(/\s/g, "");
  const buffer = Buffer.from(normalized, "base64");
  // Heuristic: if the decoded buffer is empty or the string was clearly not base64, reject it.
  if (buffer.length === 0 || !/^[A-Za-z0-9+/=]+$/.test(normalized)) {
    throw new DocGroundError("Invalid base64 string.");
  }
  return buffer;
}

async function readInput(input: Uint8Array | string): Promise<{ buffer: Buffer; mimeType: string }> {
  if (typeof input === "string") {
    const dataUri = input.match(/^data:([^;]+);base64,(.+)$/);
    if (dataUri) {
      try {
        const buffer = decodeBase64(dataUri[2]);
        const mimeType = detectMimeType(buffer);
        if (!SUPPORTED_MIME_TYPES.includes(mimeType)) {
          throw new DocGroundError(
            `Data URI payload is not a supported format. Supported: ${SUPPORTED_MIME_TYPES.join(", ")}.`
          );
        }
        return { buffer, mimeType };
      } catch (err) {
        if (err instanceof DocGroundError) throw err;
        throw new DocGroundError("Invalid data URI: could not decode base64 content.", err instanceof Error ? err : undefined);
      }
    }

    try {
      await fs.access(input);
      const buffer = await fs.readFile(input);
      const mimeType = detectMimeType(buffer);
      return { buffer, mimeType };
    } catch (err) {
      // As a last resort, try to interpret the string as a raw base64 payload.
      try {
        const buffer = decodeBase64(input);
        const mimeType = detectMimeType(buffer);
        return { buffer, mimeType };
      } catch {
        throw new DocGroundError(
          "Could not read input as a file path or as base64 data. " +
            "Provide an existing file path, a data URI (data:image/png;base64,…), or a Buffer/Uint8Array.",
          err instanceof Error ? err : undefined
        );
      }
    }
  }

  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const mimeType = detectMimeType(buffer);
  return { buffer, mimeType };
}

function wrapSchema<T>(userSchema: z.ZodType<T>) {
  const BBoxSchema = z.array(z.number()).length(4);
  const GroundingSchema = z.object({
    pageIndex: z.number(),
    field: z.string(),
    value: z.unknown(),
    bbox: BBoxSchema,
    confidence: z.number().optional(),
  });
  const CellSpanSchema = z.object({
    rowspan: z.number().optional(),
    colspan: z.number().optional(),
  });
  const TableSchema = z.object({
    pageIndex: z.number(),
    rows: z.array(z.array(z.unknown())),
    header: z.array(z.string()).optional(),
    bbox: BBoxSchema,
    html: z.string().optional(),
    spans: z.array(z.array(CellSpanSchema.optional()).optional()).optional(),
  });
  return z.object({
    data: userSchema,
    groundings: z.array(GroundingSchema).optional(),
    tables: z.array(TableSchema).optional(),
  });
}

function buildPrompt(schemaName = "document", options: ExtractionOptions = {}): string {
  const lines = [
    `Extract the ${schemaName} from the provided image(s).`,
    "Return valid JSON matching the requested schema exactly.",
    "For each extracted field, include a visual grounding with `bbox` as normalized [ymin, xmin, ymax, xmax] coordinates.",
    "If you detect tables, include them in the `tables` array with rows, header, and bbox.",
  ];
  if (options.prompt) {
    lines.push(`Additional instructions: ${options.prompt}`);
  }
  return lines.join("\n");
}

function buildRepairPrompt(basePrompt: string, report: InvariantReport): string {
  return [
    basePrompt,
    "",
    "The previous extraction failed the following invariant checks; please correct the output and return the full JSON again:",
    report.checks
      .filter((c) => !c.passed)
      .map((c) => `- ${c.id}: ${c.message ?? `diff ${c.diff}`}`)
      .join("\n"),
  ].join("\n");
}

function collectFields(data: unknown, groundings: GroundedField[]): Record<string, FieldResult> {
  const fields: Record<string, FieldResult> = {};

  function visit(value: unknown, path: string) {
    if (Array.isArray(value)) {
      value.forEach((v, i) => visit(v, path ? `${path}.${i}` : `${i}`));
      return;
    }
    if (value !== null && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) {
        visit(v, path ? `${path}.${k}` : k);
      }
      return;
    }
    const g = groundings.find((gr) => gr.field === path);
    fields[path] = {
      value,
      confidence: g?.confidence ?? 1,
      pageIndex: g?.pageIndex,
      bbox: g?.bbox,
    };
  }

  visit(data, "");
  return fields;
}

function computeGlobalConfidence(invariants: InvariantReport | undefined, groundings: GroundedField[]): number {
  const invConfidence = invariants?.confidenceScore ?? 1;
  if (groundings.length === 0) return invConfidence;
  const groundingAvg =
    groundings.reduce((sum, g) => sum + (g.confidence ?? 1), 0) / groundings.length;
  return Math.max(0, Math.min(1, invConfidence * groundingAvg));
}

export interface InferredField {
  name: string;
  type: "string" | "number" | "boolean" | "date" | "array" | "object";
  description: string;
  optional?: boolean;
  itemType?: "string" | "number" | "boolean" | "date" | "object";
}

export interface SchemaDiscoveryResult {
  inferredZodCode: string;
  detectedType: string;
  summary: string;
}

const FieldTypeSchema = z.enum(["string", "number", "boolean", "date", "array", "object"]);
const ItemTypeSchema = z.enum(["string", "number", "boolean", "date", "object"]);

const DiscoveryResponseSchema = z.object({
  detectedType: z.string(),
  summary: z.string(),
  fields: z.array(
    z.object({
      name: z.string(),
      type: FieldTypeSchema,
      description: z.string(),
      optional: z.boolean().optional(),
      itemType: ItemTypeSchema.optional(),
    })
  ),
});

function zodTypeCode(type: InferredField["type"], itemType?: InferredField["itemType"]): string {
  switch (type) {
    case "string":
      return "z.string()";
    case "number":
      return "z.number()";
    case "boolean":
      return "z.boolean()";
    case "date":
      return "z.string()";
    case "array":
      if (itemType === "object") return "z.array(z.record(z.unknown()))";
      return `z.array(z.${itemType ?? "string"}())`;
    case "object":
      return "z.record(z.unknown())";
    default:
      return "z.unknown()";
  }
}

function buildZodCode(detectedType: string, fields: InferredField[]): string {
  const safeName = detectedType
    .replace(/[^a-zA-Z0-9_]/g, "_")
    .replace(/^(?=\d)/, "_") || "Document";
  const lines = fields
    .map((f) => {
      const code = zodTypeCode(f.type, f.itemType);
      const optional = f.optional ? ".optional()" : "";
      return `  ${f.name}: ${code}${optional}, // ${f.description}`;
    })
    .join("\n");
  return `const ${safeName}Schema = z.object({\n${lines}\n});`;
}

export class DocumentExtractor {
  private baseConfig: ExtractorConfig;

  constructor(config: ExtractorConfig = {}) {
    this.baseConfig = config;
  }

  private resolveProvider(options: ExtractionOptions = {}): VLMProvider {
    if (options.customVLM) return options.customVLM;
    if (this.baseConfig.customVLM) return this.baseConfig.customVLM;
    return resolveProvider({
      provider: options.provider ?? this.baseConfig.provider,
      apiKey: options.apiKey ?? this.baseConfig.apiKey,
      model: options.model ?? this.baseConfig.model,
      baseUrl: options.baseUrl ?? this.baseConfig.baseUrl,
    });
  }

  private async ingestPage(input: Uint8Array | string): Promise<IngestedPage> {
    const { buffer, mimeType } = await readInput(input);
    if (buffer.length === 0) {
      throw new DocGroundError("Input is empty. Provide a non-empty file, Buffer or data URI.");
    }
    const base64 = toBase64String(buffer);
    const image: PageImage = { mimeType, base64, width: 0, height: 0 };

    if (isDocumentImage(mimeType)) {
      image.width = A4_PAGE_SIZE.width;
      image.height = A4_PAGE_SIZE.height;
    } else {
      try {
        const meta = await getImageMetadata(image);
        image.width = meta.width;
        image.height = meta.height;
      } catch (err) {
        throw new DocGroundError(
          "Could not decode image. Ensure the input is a valid PNG, JPEG, GIF or WebP. " +
            "If you passed a file path, check that the file exists and is not corrupt.",
          err instanceof Error ? err : undefined
        );
      }
    }

    return {
      index: 0,
      image,
      size: { width: image.width, height: image.height },
    };
  }

  private getTileOptions(options: ExtractionOptions): TileOptions | undefined {
    if (options.tiling === "off") return undefined;
    if (options.tiling === "auto" || options.tiling === undefined) {
      return { maxTileWidth: 1536, maxTileHeight: 1536, overlap: 0.15 };
    }
    return options.tiling;
  }

  private async prepareTiles(page: IngestedPage, options: ExtractionOptions): Promise<PageImage[]> {
    if (isDocumentImage(page.image.mimeType)) {
      return [page.image];
    }

    const tileOpts = this.getTileOptions(options);
    if (!tileOpts || !needsTiling(page.size, tileOpts)) {
      return [page.image];
    }

    const plan = planTiling(page.index, page.size, tileOpts);
    const tileImages: PageImage[] = [];
    for (const tile of plan.tiles) {
      const cropped = await cropTile(page.image, tile);
      tileImages.push(cropped);
      options.onProgress?.({ step: "tiling", page: page.index, tile: tile.row * tile.cols + tile.col });
    }
    return tileImages;
  }

  private runInvariants(
    data: unknown,
    tables: ExtractedTable[],
    options: ExtractionOptions
  ): InvariantReport {
    const engine = new InvariantEngine();
    for (const check of options.invariants ?? []) {
      engine.addCheck(check);
    }
    const context: Record<string, unknown> =
      data !== null && typeof data === "object" ? { ...data, tables } : { value: data, tables };
    return engine.check(context);
  }

  private async callProvider(
    provider: VLMProvider,
    tileImages: PageImage[],
    prompt: string,
    schema: Record<string, unknown>,
    options: ExtractionOptions
  ): Promise<RawVLMResponse> {
    options.onProgress?.({ step: "vlm", page: 0 });
    return provider.extract({
      images: tileImages,
      prompt,
      schema,
      responseMimeType: "application/json",
      maxTokens: options.maxTokens,
      temperature: options.temperature ?? 0,
      seed: options.seed,
    });
  }

  async extract<T>(
    input: Uint8Array | string,
    schema: z.ZodType<T>,
    options?: ExtractionOptions
  ): Promise<ExtractionResult<T>> {
    const start = Date.now();
    const opts = options ?? {};
    const provider = this.resolveProvider(opts);

    const page = await this.ingestPage(input);
    const tileImages = await this.prepareTiles(page, opts);

    const wrappedSchema = wrapSchema(schema);
    const providerSchema = compileZodToJsonSchema(wrappedSchema);
    const prompt = buildPrompt(schema.constructor.name, opts);

    let raw: RawVLMResponse;
    try {
      raw = await this.callProvider(provider, tileImages, prompt, providerSchema, opts);
    } catch (err) {
      throw new DocGroundError(
        `Provider "${provider.name}" failed during extraction.`,
        err instanceof Error ? err : undefined
      );
    }

    let parsed: { data: unknown; groundings?: GroundedField[]; tables?: ExtractedTable[] };
    try {
      parsed = JSON.parse(raw.text);
    } catch (err) {
      throw new DocGroundError(
        `Provider "${provider.name}" returned invalid JSON: ${raw.text.slice(0, 200)}`,
        err instanceof Error ? err : undefined
      );
    }

    let data: T;
    try {
      data = wrappedSchema.shape.data.parse(parsed.data) as T;
    } catch (err) {
      throw new DocGroundError(
        `Provider "${provider.name}" output does not match the requested schema.`,
        err instanceof Error ? err : undefined
      );
    }
    let groundings = parsed.groundings ?? [];
    let tables = parsed.tables ?? [];
    let invariantReport: InvariantReport | undefined;
    let repairs = 0;

    if (opts.prove) {
      invariantReport = this.runInvariants(data, tables, opts);

      if (!invariantReport.ok && opts.autoRepair) {
        const repairPrompt = buildRepairPrompt(prompt, invariantReport);
        let repairRaw: RawVLMResponse;
        try {
          repairRaw = await this.callProvider(
            provider,
            tileImages,
            repairPrompt,
            providerSchema,
            opts
          );
        } catch (err) {
          throw new DocGroundError(
            `Provider "${provider.name}" failed during auto-repair.`,
            err instanceof Error ? err : undefined
          );
        }
        let repairParsed: typeof parsed;
        try {
          repairParsed = JSON.parse(repairRaw.text);
        } catch (err) {
          throw new DocGroundError(
            `Provider "${provider.name}" returned invalid JSON during auto-repair: ${repairRaw.text.slice(0, 200)}`,
            err instanceof Error ? err : undefined
          );
        }
        try {
          data = wrappedSchema.shape.data.parse(repairParsed.data) as T;
        } catch (err) {
          throw new DocGroundError(
            `Provider "${provider.name}" auto-repair output does not match the requested schema.`,
            err instanceof Error ? err : undefined
          );
        }
        groundings = repairParsed.groundings ?? [];
        tables = repairParsed.tables ?? [];
        invariantReport = this.runInvariants(data, tables, opts);
        repairs = 1;
      }
    }

    const stitchedTables = new TableStitcher().stitch(tables);
    const confidence = computeGlobalConfidence(invariantReport, groundings);
    const fields = collectFields(data, groundings);

    return {
      data,
      confidence,
      fields,
      tables: stitchedTables,
      groundings,
      invariants: invariantReport,
      provenance: {
        provider: provider.name,
        model: (provider as { model?: string }).model ?? "unknown",
        durationMs: Date.now() - start,
        tilesUsed: tileImages.length,
        repairs,
      },
    };
  }

  /**
   * Discover the document type and suggest a Zod schema by visually inspecting
   * the provided file, buffer or data URI.
   */
  async inferSchema(input: Uint8Array | string, options?: ExtractionOptions): Promise<SchemaDiscoveryResult> {
    const opts = { maxTokens: 4096, temperature: 0, ...options };
    const provider = this.resolveProvider(opts);
    const page = await this.ingestPage(input);
    const tileImages = await this.prepareTiles(page, opts);

    const prompt = [
      "You are a document schema discovery assistant.",
      "Inspect the provided document and identify its real-world document type (invoice, contract, technical specification, business guide, financial report, etc.).",
      "Return a concise summary, the detected document type, and a list of the most important fields that should be extracted from this document.",
      "For each field provide a name, Zod-compatible type (string, number, boolean, date, array, object), a brief description, whether it is optional, and for arrays the primitive itemType.",
      "Return valid JSON only.",
      ...(opts.prompt ? [`Additional instructions: ${opts.prompt}`] : []),
    ].join("\n");

    const schema = compileZodToJsonSchema(DiscoveryResponseSchema);
    let raw: RawVLMResponse;
    try {
      raw = await this.callProvider(provider, tileImages, prompt, schema, opts);
    } catch (err) {
      throw new DocGroundError(
        `Provider "${provider.name}" failed during schema discovery.`,
        err instanceof Error ? err : undefined
      );
    }

    let parsed: z.infer<typeof DiscoveryResponseSchema>;
    try {
      parsed = DiscoveryResponseSchema.parse(JSON.parse(raw.text));
    } catch (err) {
      throw new DocGroundError(
        `Provider "${provider.name}" returned invalid schema discovery JSON: ${raw.text.slice(0, 200)}`,
        err instanceof Error ? err : undefined
      );
    }
    const inferredZodCode = buildZodCode(parsed.detectedType, parsed.fields);

    return {
      detectedType: parsed.detectedType,
      summary: parsed.summary,
      inferredZodCode,
    };
  }
}
