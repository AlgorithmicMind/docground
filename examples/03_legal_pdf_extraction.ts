import { z } from "zod";
import { DocumentExtractor } from "../src/core/extractor.js";
import { loadEnvFile, section, loadFixture } from "./_shared.js";

loadEnvFile();

const ContractSchema = z.object({
  contractTitle: z.string(),
  provider: z.string(),
  client: z.string(),
  effectiveDate: z.string(),
  termMonths: z.number(),
  monthlyFee: z.number(),
  currency: z.string(),
  governingLaw: z.string(),
});

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    console.error("❌ GEMINI_API_KEY not found in .env or environment.");
    process.exit(1);
  }

  const { filePath, buffer, size } = await loadFixture("tests/fixtures/sample_contract.pdf");

  const extractor = new DocumentExtractor();

  const result = await extractor.extract(buffer, ContractSchema, {
    provider: "gemini",
    prove: true,
    invariants: [
      { id: "term_value", expression: "termMonths * monthlyFee === 54000" },
      { id: "has_currency", expression: "currency.length > 0" },
    ],
  });

  section("⚖️ LEGAL PDF EXTRACTION", {
    file: filePath,
    bytes: size,
    kb: (size / 1024).toFixed(2),
    mime: "application/pdf",
  });

  section("🎯 EXTRACTED DATA", result.data);

  section("📍 GROUNDING", {
    fieldCount: result.groundings.length,
    sample: result.groundings.slice(0, 6),
  });

  section("⚖️ INVARIANTS", result.invariants);
  section("ℹ️ PROVENANCE", result.provenance);

  if (!result.invariants?.ok) {
    console.log("\n⚠️ Invariants did not pass. Check extraction output.");
    process.exit(1);
  }

  console.log("\n✅ Legal PDF extraction completed.");
}

main().catch((err) => {
  console.error("\n❌ Legal PDF extraction failed:", err);
  process.exit(1);
});
