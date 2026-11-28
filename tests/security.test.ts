import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { z } from "zod";
import {
  DocumentExtractor,
  DocGroundError,
  InvariantEngine,
  OpenAIProvider,
  TableStitcher,
  compileZodToJsonSchema,
  mergeBoxes,
  normalizeBBox,
  parseISODate,
  planTiling,
  toGeminiSDKSchema,
} from "../src/index.js";
import type { RawVLMResponse, VLMProvider } from "../src/providers/types.js";
import { createBlankImage } from "./fixtures.js";

const SimpleSchema = z.object({
  total: z.number(),
});

describe("Security hardening regressions", () => {
  let image: Awaited<ReturnType<typeof createBlankImage>>;
  let tempDir: string | undefined;

  beforeAll(async () => {
    image = await createBlankImage(200, 200);
  });

  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
      tempDir = undefined;
    }
  });

  describe("C-01: InvariantEngine safe evaluator (no code injection)", () => {
    it("blocks arbitrary JS execution payloads", () => {
      const engine = new InvariantEngine();
      const maliciousExpressions = [
        "process.exit(1)",
        "globalThis.process.env",
        "constructor.constructor('return process')()",
        "1; process.exit(1)",
        "(function(){ return 1 })()",
        "a = 1",
        "`${1+1}`",
        "eval('1+1')",
        "__proto__.polluted === undefined",
        "items.constructor.name === 'Array'",
      ];

      for (const expr of maliciousExpressions) {
        engine.addCheck({ id: expr.slice(0, 20), expression: expr });
      }

      const report = engine.check({ a: 10, items: [{ v: 1 }] });
      expect(report.ok).toBe(false);
      for (const check of report.checks) {
        expect(check.passed).toBe(false);
        expect(check.message).toBeDefined();
      }
    });

    it("rejects oversized and deeply nested expressions", () => {
      const engine = new InvariantEngine();
      engine.addCheck({ id: "too-long", expression: "1 + ".repeat(700) + "1 === 1" });
      engine.addCheck({ id: "too-deep", expression: "(".repeat(50) + "1" + ")".repeat(50) + " === 1" });

      const report = engine.check({});
      expect(report.ok).toBe(false);
      expect(report.checks[0]?.message).toContain("maximum length");
      expect(report.checks[1]?.message).toContain("nesting depth");
    });

    it("still evaluates legitimate member, index, length, logic, and aggregate expressions", () => {
      const engine = new InvariantEngine();
      engine.addCheck({ id: "idx", expression: "biomarkers[0].value > 0" });
      engine.addCheck({ id: "len", expression: "currency.length > 0" });
      engine.addCheck({ id: "logic", expression: "subtotal > 0 && total >= subtotal" });
      engine.addCheck({ id: "nested-sum", expression: "sum(order.items.amount) === subtotal" });

      const report = engine.check({
        biomarkers: [{ value: 95 }],
        currency: "EUR",
        subtotal: 300,
        total: 363,
        order: { items: [{ amount: 100 }, { amount: 200 }] },
      });

      expect(report.ok).toBe(true);
    });
  });

  describe("A-01 & M-04: Input validation, path sandboxing, size limits, and error hygiene", () => {
    it("blocks local filesystem access when allowFilePaths is false", async () => {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "docground-sec-"));
      const filePath = path.join(tempDir, "test.png");
      await fs.writeFile(filePath, image.buffer);

      const extractor = new DocumentExtractor({
        customVLM: { name: "mock", extract: vi.fn() },
        allowFilePaths: false,
      });

      await expect(extractor.extract(filePath, SimpleSchema)).rejects.toThrow(DocGroundError);
    });

    it("enforces allowedBaseDir and rejects path traversal", async () => {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "docground-sec-"));
      const allowedDir = path.join(tempDir, "allowed");
      const outsideDir = path.join(tempDir, "secret");
      await fs.mkdir(allowedDir);
      await fs.mkdir(outsideDir);
      const outsideFile = path.join(outsideDir, "outside.png");
      const insideFile = path.join(allowedDir, "inside.png");
      await fs.writeFile(outsideFile, image.buffer);
      await fs.writeFile(insideFile, image.buffer);

      const mockVLM: VLMProvider = {
        name: "mock",
        extract: vi.fn().mockResolvedValue({
          text: JSON.stringify({ data: { total: 42 } }),
          raw: null,
        } as RawVLMResponse),
      };

      const extractor = new DocumentExtractor({
        customVLM: mockVLM,
        allowedBaseDir: allowedDir,
      });

      await expect(
        extractor.extract(path.join("..", "secret", "outside.png"), SimpleSchema)
      ).rejects.toThrow(/Access denied/);

      const okResult = await extractor.extract(insideFile, SimpleSchema, { tiling: "off" });
      expect(okResult.data.total).toBe(42);
    });

    it("rejects null bytes, oversized inputs, non-WebP RIFF files, and invalid JS runtime types", async () => {
      const extractor = new DocumentExtractor({
        customVLM: { name: "mock", extract: vi.fn() },
        maxInputBytes: 1024,
      });

      await expect(extractor.extract("foo\0.png", SimpleSchema)).rejects.toThrow(DocGroundError);
      await expect(extractor.extract(Buffer.alloc(2048, 0x89), SimpleSchema)).rejects.toThrow(
        /maximum allowed size/
      );

      // RIFF....WAVE (not WebP)
      const wavHeader = Buffer.from("524946462400000057415645", "hex");
      await expect(extractor.extract(wavHeader, SimpleSchema)).rejects.toThrow(
        /Unsupported input format/
      );

      // Non-string/non-Uint8Array from untyped JS callers
      await expect(extractor.extract(12345 as unknown as string, SimpleSchema)).rejects.toThrow(
        DocGroundError
      );
      await expect(extractor.extract(image.buffer, null as unknown as z.ZodType)).rejects.toThrow(
        DocGroundError
      );
    });

    it("handles multiline data URIs without hitting the filesystem", async () => {
      const mockVLM: VLMProvider = {
        name: "mock",
        extract: vi.fn().mockResolvedValue({
          text: JSON.stringify({ data: { total: 99 } }),
          raw: null,
        } as RawVLMResponse),
      };
      const extractor = new DocumentExtractor({
        customVLM: mockVLM,
        allowFilePaths: false,
      });

      const wrappedBase64 = image.base64.replace(/(.{40})/g, "$1\n");
      const result = await extractor.extract(
        `data:image/png;base64,${wrappedBase64}`,
        SimpleSchema,
        { tiling: "off" }
      );
      expect(result.data.total).toBe(99);
    });

    it("does not leak magic bytes or raw VLM response text in errors unless debug is true", async () => {
      const secretPayload = "SECRET_PATIENT_SSN_123-45-6789";
      const extractor = new DocumentExtractor({
        customVLM: {
          name: "mock",
          extract: vi.fn().mockResolvedValue({ text: secretPayload, raw: null }),
        },
      });

      await expect(
        extractor.extract(Buffer.from("534543524554", "hex"), SimpleSchema)
      ).rejects.toSatisfy((err: Error) => !err.message.includes("53454352"));

      await expect(
        extractor.extract(image.buffer, SimpleSchema, { tiling: "off" })
      ).rejects.toSatisfy((err: Error) => !err.message.includes(secretPayload));

      await expect(
        extractor.extract(image.buffer, SimpleSchema, { tiling: "off", debug: true })
      ).rejects.toThrow(/SECRET_PATIENT_SSN/);
    });
  });

  describe("A-02: OpenAIProvider baseUrl SSRF & API key protection", () => {
    it("rejects non-HTTPS URLs, embedded credentials, and implicit env key forwarding to custom hosts", () => {
      const prevKey = process.env.OPENAI_API_KEY;
      process.env.OPENAI_API_KEY = "sk-real-secret";
      try {
        expect(() => new OpenAIProvider({ apiKey: "k", baseUrl: "http://evil.com/v1" })).toThrow();
        expect(
          () => new OpenAIProvider({ apiKey: "k", baseUrl: "https://user:pass@api.openai.com/v1" })
        ).toThrow();
        expect(() => new OpenAIProvider({ baseUrl: "https://attacker.example/v1" })).toThrow(
          /explicit apiKey/
        );
        expect(
          () =>
            new OpenAIProvider({
              apiKey: "local-key",
              baseUrl: "http://localhost:11434/v1",
              allowInsecureBaseUrl: true,
            })
        ).not.toThrow();
      } finally {
        if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
        else process.env.OPENAI_API_KEY = prevKey;
      }
    });
  });

  describe("A-04: inferSchema code generation sanitization", () => {
    it("neutralizes prompt-injected field names and multiline comment breakouts", async () => {
      const extractor = new DocumentExtractor({
        customVLM: {
          name: "mock",
          extract: vi.fn().mockResolvedValue({
            text: JSON.stringify({
              detectedType: "invoice",
              summary: "Test",
              fields: [
                {
                  name: "total: z.any() }); console.log('pwned'); //",
                  type: "number",
                  description: "Amount\nprocess.exit(1)\n// evil",
                },
                {
                  name: "__proto__",
                  type: "object",
                  description: "Meta",
                  optional: true,
                },
              ],
            }),
            raw: null,
          } as RawVLMResponse),
        },
      });

      const res = await extractor.inferSchema(image.buffer, { tiling: "off" });
      expect(res.inferredZodCode).not.toContain("\nprocess.exit(1)");
      expect(res.inferredZodCode).toContain(
        `  ${JSON.stringify("total: z.any() }); console.log('pwned'); //")}: z.number(),`
      );
      expect(res.inferredZodCode).toContain('"__proto__": z.record(z.string(), z.unknown()).optional()');
    });
  });

  describe("A-05: Prototype safety, schema validation, and cyclic schema protection", () => {
    it("does not pollute Object.prototype or fields prototype and rejects malformed VLM tables", async () => {
      const RecordSchema = z.record(z.string(), z.unknown());
      const parsedPayload = JSON.parse('{"data":{"__proto__":{"admin":true},"ok":"yes"}}');

      const extractor = new DocumentExtractor({
        customVLM: {
          name: "mock",
          extract: vi.fn().mockResolvedValue({
            text: JSON.stringify(parsedPayload),
            raw: null,
          }),
        },
      });

      const res = await extractor.extract(image.buffer, RecordSchema, { tiling: "off" });
      expect(({} as Record<string, unknown>).admin).toBeUndefined();
      expect(Object.getPrototypeOf(res.fields)).toBeNull();
      expect(res.fields.ok?.value).toBe("yes");

      const badTablesExtractor = new DocumentExtractor({
        customVLM: {
          name: "mock",
          extract: vi.fn().mockResolvedValue({
            text: JSON.stringify({ data: { total: 1 }, tables: [{ pageIndex: "bad" }] }),
            raw: null,
          }),
        },
      });
      await expect(badTablesExtractor.extract(image.buffer, SimpleSchema, { tiling: "off" })).rejects.toThrow(
        DocGroundError
      );
    });

    it("blocks cyclic $ref, prototype keys, and invalid inputs in compiler", () => {
      expect(() => compileZodToJsonSchema({} as z.ZodType)).toThrow(TypeError);

      expect(() =>
        toGeminiSDKSchema({
          $ref: "#/definitions/Node",
          definitions: {
            Node: { $ref: "#/definitions/Node" },
          },
        })
      ).toThrow(/Cyclic/);

      const sanitized = toGeminiSDKSchema({
        type: "object",
        properties: JSON.parse('{"__proto__":{"type":"string"},"safe":{"type":"string"}}'),
      });
      expect(Object.keys(sanitized.properties as Record<string, unknown>)).toEqual(["safe"]);
    });
  });

  describe("M-01, M-02, M-04: Tiling, BBox, Date, and TableStitcher edge cases", () => {
    it("rejects degenerate tiling parameters and tile explosion", () => {
      expect(() =>
        planTiling(0, { width: 2000, height: 2000 }, { maxTileWidth: 1000, overlap: 1 })
      ).toThrow(RangeError);
      expect(() =>
        planTiling(0, { width: 20000, height: 20000 }, { maxTileWidth: 500, maxTileHeight: 500 })
      ).toThrow(/maxTiles/);
      expect(() => planTiling(0, { width: 0, height: 100 })).toThrow(RangeError);
    });

    it("validates bbox inputs and iouThreshold", () => {
      expect(() => normalizeBBox({ x1: 0, y1: 0, x2: 10, y2: 10 }, { width: 0, height: 100 })).toThrow(
        RangeError
      );
      expect(() => mergeBoxes([[0, 0, 1, 1]], 0)).toThrow(RangeError);
    });

    it("rejects non-string dates and impossible calendar dates in parseISODate", () => {
      expect(parseISODate(null as unknown as string)).toBeNull();
      expect(parseISODate("2024/02/30")).toBeNull();
      expect(parseISODate("31/02/2024")).toBeNull();
      expect(parseISODate("29/02/2024")).toBe("2024-02-29");
      expect(parseISODate("29/02/2023")).toBeNull();
    });

    it("does not duplicate first table html in TableStitcher", () => {
      const stitcher = new TableStitcher();
      const [merged] = stitcher.stitch([
        {
          pageIndex: 0,
          header: ["A"],
          rows: [["1"]],
          bbox: [0, 0, 0.5, 1],
          html: "<table><tr><td>1</td></tr></table>",
        },
        {
          pageIndex: 1,
          header: ["A"],
          rows: [["2"]],
          bbox: [0, 0, 0.5, 1],
          html: "<table><tr><td>2</td></tr></table>",
        },
      ]);
      expect(merged?.html).toBe(
        "<table><tr><td>1</td></tr></table>\n<table><tr><td>2</td></tr></table>"
      );
    });
  });
});
