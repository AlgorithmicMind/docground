import { describe, it, expect, vi, beforeAll } from "vitest";
import { z } from "zod";
import { DocumentExtractor } from "../src/core/extractor.js";
import { compileZodToJsonSchema } from "../src/compiler/zod-compiler.js";
import type { VLMProvider, RawVLMResponse } from "../src/providers/types.js";
import { createBlankImage } from "./fixtures.js";

const LegalContractSchema = z.object({
  contractNumber: z.string(),
  parties: z.object({
    client: z.string(),
    contractor: z.string(),
  }),
  effectiveDate: z.string(),
  termYears: z.number(),
  clauseCount: z.number(),
  penaltyAmount: z.number(),
});

const EngineeringSpecSchema = z.object({
  project: z.string(),
  revision: z.string(),
  material: z.string(),
  dimensions: z.object({
    length: z.number(),
    width: z.number(),
    height: z.number(),
  }),
  tolerances: z.object({
    linear: z.number(),
    angular: z.number(),
  }),
  testResults: z.array(
    z.object({
      test: z.string(),
      passed: z.boolean(),
      value: z.number(),
    })
  ),
});

const ClinicalReportSchema = z.object({
  patient: z.object({
    name: z.string(),
    id: z.string(),
    dob: z.string(),
  }),
  reportDate: z.string(),
  biomarkers: z.array(
    z.object({
      marker: z.string(),
      value: z.number(),
      unit: z.string(),
      referenceRange: z.string(),
    })
  ),
});

function mockProvider(responseData: unknown): VLMProvider {
  return {
    name: "mock",
    extract: vi.fn().mockResolvedValue({
      text: JSON.stringify({ data: responseData, groundings: [] }),
      raw: null,
    } as RawVLMResponse),
  };
}

describe("Multi-Domain Extraction", () => {
  let image: Awaited<ReturnType<typeof createBlankImage>>;

  beforeAll(async () => {
    image = await createBlankImage(800, 600);
  });

  it("compiles heterogeneous Zod schemas to valid JSON Schema", () => {
    expect(compileZodToJsonSchema(LegalContractSchema)).toMatchObject({ type: "object" });
    expect(compileZodToJsonSchema(EngineeringSpecSchema)).toMatchObject({ type: "object" });
    expect(compileZodToJsonSchema(ClinicalReportSchema)).toMatchObject({ type: "object" });
  });

  it("extracts a Legal Contract", async () => {
    const data = {
      contractNumber: "CNT-2026-001",
      parties: { client: "Acme Corp", contractor: "BuildRight LLC" },
      effectiveDate: "2026-01-15",
      termYears: 3,
      clauseCount: 12,
      penaltyAmount: 50000,
    };
    const extractor = new DocumentExtractor({ customVLM: mockProvider(data) });
    const result = await extractor.extract(image.buffer, LegalContractSchema, { tiling: "off" });

    expect(result.data).toEqual(data);
    expect(result.data.parties.client).toBe("Acme Corp");
    expect(result.confidence).toBeGreaterThan(0);
  });

  it("extracts an Engineering Spec", async () => {
    const data = {
      project: "Brigde-Alpha",
      revision: "Rev-C",
      material: "Steel S355",
      dimensions: { length: 1200, width: 400, height: 80 },
      tolerances: { linear: 0.5, angular: 0.25 },
      testResults: [
        { test: "Tensile", passed: true, value: 520 },
        { test: "Compression", passed: true, value: 410 },
      ],
    };
    const extractor = new DocumentExtractor({ customVLM: mockProvider(data) });
    const result = await extractor.extract(image.buffer, EngineeringSpecSchema, { tiling: "off" });

    expect(result.data.project).toBe("Brigde-Alpha");
    expect(result.data.dimensions.height).toBe(80);
    expect(result.data.testResults).toHaveLength(2);
  });

  it("extracts a Clinical Report with biomarkers", async () => {
    const data = {
      patient: { name: "John Doe", id: "PAT-987654", dob: "1985-03-15" },
      reportDate: "2026-08-30",
      biomarkers: [
        { marker: "Glucose", value: 95, unit: "mg/dL", referenceRange: "70 - 100" },
        { marker: "LDL", value: 110, unit: "mg/dL", referenceRange: "< 130" },
      ],
    };
    const extractor = new DocumentExtractor({ customVLM: mockProvider(data) });
    const result = await extractor.extract(image.buffer, ClinicalReportSchema, { tiling: "off" });

    expect(result.data.patient.name).toBe("John Doe");
    expect(result.data.biomarkers[0]?.marker).toBe("Glucose");
    expect(result.data.biomarkers).toHaveLength(2);
  });

  it("runs invariants across domains", async () => {
    const data = {
      contractNumber: "CNT-2026-002",
      parties: { client: "Client A", contractor: "Contractor B" },
      effectiveDate: "2026-02-01",
      termYears: 2,
      clauseCount: 8,
      penaltyAmount: 10000,
    };
    const extractor = new DocumentExtractor({ customVLM: mockProvider(data) });
    const result = await extractor.extract(image.buffer, LegalContractSchema, {
      tiling: "off",
      prove: true,
      invariants: [{ id: "min-clauses", expression: "clauseCount >= 5" }],
    });

    expect(result.invariants?.ok).toBe(true);
  });
});
