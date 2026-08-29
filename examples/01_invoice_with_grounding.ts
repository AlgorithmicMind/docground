import { z } from "zod";
import { DocumentExtractor } from "../src/core/extractor.js";
import { loadEnvFile, section, loadFixture } from "./_shared.js";

loadEnvFile();

const InvoiceItem = z.object({
  description: z.string(),
  quantity: z.number(),
  unitPrice: z.number(),
  vatRate: z.number(),
  lineTotal: z.number(),
});

const InvoiceSchema = z.object({
  invoiceNumber: z.string(),
  date: z.string(),
  client: z.string(),
  items: z.array(InvoiceItem),
  subtotal: z.number(),
  tax: z.number(),
  total: z.number(),
});

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    console.error("❌ GEMINI_API_KEY not found in .env or environment.");
    process.exit(1);
  }

  const { filePath, buffer, size } = await loadFixture("tests/fixtures/sample_invoice.png");

  const extractor = new DocumentExtractor();

  const result = await extractor.extract(buffer, InvoiceSchema, {
    provider: "gemini",
    prove: true,
    invariants: [{ id: "balance", expression: "subtotal + tax === total" }],
  });

  section("🧾 INVOICE EXTRACTION", {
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

  console.log("\n✅ Invoice extraction completed.");
}

main().catch((err) => {
  console.error("\n❌ Invoice extraction failed:", err);
  process.exit(1);
});
