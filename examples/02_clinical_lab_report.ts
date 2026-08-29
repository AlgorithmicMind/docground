import { z } from "zod";
import { DocumentExtractor } from "../src/core/extractor.js";
import { loadEnvFile, section, loadFixture } from "./_shared.js";

loadEnvFile();

const Biomarker = z.object({
  marker: z.string(),
  value: z.number(),
  unit: z.string(),
  referenceRange: z.string(),
});

const LabReportSchema = z.object({
  patientName: z.string(),
  patientId: z.string(),
  dateOfBirth: z.string(),
  reportDate: z.string(),
  biomarkers: z.array(Biomarker),
});

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    console.error("❌ GEMINI_API_KEY not found in .env or environment.");
    process.exit(1);
  }

  const { filePath, buffer, size } = await loadFixture("tests/fixtures/sample_lab_report.png");

  const extractor = new DocumentExtractor();

  const result = await extractor.extract(buffer, LabReportSchema, {
    provider: "gemini",
    prove: true,
    invariants: [
      { id: "biomarker_count", expression: "biomarkers.length >= 5" },
      { id: "glucose_positive", expression: "biomarkers[0].value > 0" },
    ],
  });

  section("🩺 CLINICAL LAB REPORT", {
    file: filePath,
    bytes: size,
    kb: (size / 1024).toFixed(2),
  });

  section("🎯 EXTRACTED DATA", result.data);

  section("📍 GROUNDING", {
    fieldCount: result.groundings.length,
    sample: result.groundings.slice(0, 6),
  });

  section("⚖️ INVARIANTS", result.invariants);
  section("ℹ️ PROVENANCE", result.provenance);

  if (!result.invariants?.ok) {
    process.exit(1);
  }

  console.log("\n✅ Clinical lab report extraction completed.");
}

main().catch((err) => {
  console.error("\n❌ Lab report extraction failed:", err);
  process.exit(1);
});
