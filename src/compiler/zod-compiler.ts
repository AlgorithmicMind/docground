import { z } from "zod";

/**
 * Generic OpenAPI 3.0.3 / JSON Schema object.
 */
export type JsonSchema = Record<string, unknown>;

/**
 * Gemini's `responseSchema` accepts an OpenAPI 3.0.3 compatible JSON Schema.
 * @deprecated alias for JsonSchema; kept for backwards compatibility.
 */
export type GeminiResponseSchema = JsonSchema;

const MAX_SCHEMA_DEPTH = 64;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function cleanJsonSchema(schema: Record<string, unknown>): JsonSchema {
  // Remove unsupported keys for strict provider subsets.
  delete schema.$schema;
  delete schema.$id;
  return schema;
}

/**
 * Compile a Zod schema to a generic OpenAPI/JSON Schema compatible with
 * OpenAI, Anthropic and the Gemini REST API.
 */
export function compileZodToJsonSchema(schema: z.ZodType<any>): JsonSchema {
  if (!schema || typeof (schema as { parse?: unknown }).parse !== "function") {
    throw new TypeError("compileZodToJsonSchema requires a valid Zod schema.");
  }
  const jsonSchema = z.toJSONSchema(schema, {
    target: "openapi-3.0",
    unrepresentable: "any",
  }) as Record<string, unknown>;
  return cleanJsonSchema(jsonSchema);
}

/**
 * Compile an arbitrary Zod schema into a Gemini-compatible `responseSchema`.
 * Supports primitives, arrays, nested objects, optionals and enums.
 *
 * @param schema - A Zod schema describing the desired response shape.
 * @returns A JSON Schema object ready to be passed to Gemini's responseSchema.
 */
export function compileZodToGeminiSchema(schema: z.ZodType<any>): JsonSchema {
  return compileZodToJsonSchema(schema);
}

const geminiTypeMap: Record<string, string> = {
  string: "STRING",
  number: "NUMBER",
  integer: "INTEGER",
  boolean: "BOOLEAN",
  array: "ARRAY",
  object: "OBJECT",
};

function isSchemaObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullSchema(value: unknown): boolean {
  if (!isSchemaObject(value)) return false;
  if (value.type === "null") return true;
  if (Array.isArray(value.type) && value.type.length === 1 && value.type[0] === "null") {
    return true;
  }
  return false;
}

function mapType(typeValue: unknown): { type?: string; nullable?: boolean } {
  if (typeof typeValue === "string") {
    if (typeValue === "null") return {};
    return { type: geminiTypeMap[typeValue] ?? typeValue.toUpperCase() };
  }
  if (Array.isArray(typeValue)) {
    const nonNull = typeValue.filter((t) => t !== "null") as string[];
    const result: { type?: string; nullable?: boolean } = {};
    const firstNonNull = nonNull[0];
    if (firstNonNull !== undefined) {
      result.type = geminiTypeMap[firstNonNull] ?? firstNonNull.toUpperCase();
    }
    if (typeValue.includes("null")) {
      result.nullable = true;
    }
    return result;
  }
  return { type: typeValue as string | undefined };
}

function convertToGeminiSDKSchema(
  schema: JsonSchema,
  depth: number,
  seenRefs: Set<string>,
  rootDefinitions?: Record<string, JsonSchema>
): Record<string, unknown> {
  if (depth > MAX_SCHEMA_DEPTH) {
    throw new RangeError(`Schema exceeds maximum conversion depth of ${MAX_SCHEMA_DEPTH}.`);
  }
  if (!isSchemaObject(schema)) {
    return {};
  }

  const definitions = isSchemaObject((schema as { definitions?: JsonSchema }).definitions)
    ? ((schema as { definitions?: Record<string, JsonSchema> }).definitions)
    : rootDefinitions;

  // Resolve $ref from definitions if present.
  if (typeof schema.$ref === "string" && definitions) {
    const ref = schema.$ref.replace(/^#\//, "").replace(/^definitions\//, "");
    if (!FORBIDDEN_KEYS.has(ref) && Object.hasOwn(definitions, ref)) {
      if (seenRefs.has(ref)) {
        throw new RangeError(`Cyclic JSON Schema $ref detected: "${ref}".`);
      }
      const nextSeen = new Set(seenRefs);
      nextSeen.add(ref);
      const target = definitions[ref];
      if (target) {
        return convertToGeminiSDKSchema(target, depth + 1, nextSeen, definitions);
      }
    }
  }

  // Fold anyOf [A, null] into A with nullable: true.
  if (Array.isArray(schema.anyOf)) {
    const hasNull = schema.anyOf.some(isNullSchema);
    const nonNull = schema.anyOf.filter((s) => !isNullSchema(s)) as JsonSchema[];

    if (nonNull.length === 1 && nonNull[0]) {
      const folded = convertToGeminiSDKSchema(nonNull[0], depth + 1, seenRefs, definitions);
      if (hasNull) {
        folded.nullable = true;
      }
      return folded;
    }

    if (nonNull.length > 1) {
      const out: Record<string, unknown> = {
        anyOf: nonNull.map((s) => convertToGeminiSDKSchema(s, depth + 1, seenRefs, definitions)),
      };
      if (hasNull) {
        out.nullable = true;
      }
      return out;
    }

    if (hasNull) {
      return { nullable: true };
    }
  }

  const out: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(schema)) {
    if (
      FORBIDDEN_KEYS.has(key) ||
      key === "$schema" ||
      key === "$id" ||
      key === "$ref" ||
      key === "additionalProperties"
    ) {
      continue;
    }

    if (key === "type") {
      const { type, nullable } = mapType(value);
      if (type) out.type = type;
      if (nullable) out.nullable = true;
      continue;
    }

    if (key === "properties" && isSchemaObject(value)) {
      const mapped: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (FORBIDDEN_KEYS.has(k)) continue;
        mapped[k] = convertToGeminiSDKSchema(v as JsonSchema, depth + 1, seenRefs, definitions);
      }
      out.properties = mapped;
      continue;
    }

    if (key === "items" && isSchemaObject(value)) {
      out.items = convertToGeminiSDKSchema(value as JsonSchema, depth + 1, seenRefs, definitions);
      continue;
    }

    if (key === "enum" && Array.isArray(value)) {
      out.enum = value.map((v) =>
        v === null ? "null" : typeof v === "object" ? JSON.stringify(v) : String(v)
      );
      continue;
    }

    if (isSchemaObject(value)) {
      out[key] = convertToGeminiSDKSchema(value as JsonSchema, depth + 1, seenRefs, definitions);
    } else {
      out[key] = value;
    }
  }

  return out;
}

/**
 * Convert a generic JSON Schema into the native `@google/genai` `Schema` object.
 * This maps lowercase JSON Schema types to the SDK's `Type` enum values, strips
 * unsupported fields such as `additionalProperties`, and folds `null` branches
 * into `nullable`.
 */
export function toGeminiSDKSchema(schema: JsonSchema): Record<string, unknown> {
  return convertToGeminiSDKSchema(schema, 0, new Set());
}
