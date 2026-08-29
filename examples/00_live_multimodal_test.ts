import { readFileSync } from "fs";
import { promises as fs } from "fs";
import path from "path";
import { z } from "zod";
import { DocumentExtractor } from "../src/core/extractor.js";

function loadEnvFile(filePath = ".env"): void {
  try {
    const content = readFileSync(filePath, "utf-8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed === "" || trimmed.startsWith("#")) continue;
      const [key, ...valueParts] = trimmed.split("=");
      if (!key) continue;
      const value = valueParts.join("=").trim();
      if (process.env[key] === undefined) {
        process.env[key] = value.replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    // .env is optional; process.env may already contain the keys.
  }
}

function parseArgs(): { file: string } {
  const args = process.argv.slice(2);
  let file = "tests/fixtures/sample_invoice.png";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--file" && args[i + 1]) {
      file = args[i + 1];
      i++;
    }
  }
  return { file };
}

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

function section(title: string, body: unknown) {
  console.log("\n" + "=".repeat(60));
  console.log(title);
  console.log("=".repeat(60));
  console.log(typeof body === "string" ? body : JSON.stringify(body, null, 2));
}

async function main() {
  loadEnvFile();

  const { file } = parseArgs();
  const filePath = path.resolve(file);

  if (!process.env.GEMINI_API_KEY) {
    console.error("❌ GEMINI_API_KEY not found in .env or environment.");
    process.exit(1);
  }

  const buffer = await fs.readFile(filePath);
  const stats = await fs.stat(filePath);

  const extractor = new DocumentExtractor();

  console.log("\n" + "🔮 DOCGROUND LIVE MULTIMODAL TEST".padStart(60, "="));

  const result = await extractor.extract(buffer, InvoiceSchema, {
    provider: "gemini",
    prove: true,
    invariants: [{ id: "balance", expression: "subtotal + tax === total" }],
  });

  section("📄 [DOCUMENTO PROCESADO]", {
    file: path.basename(filePath),
    path: filePath,
    bytes: stats.size,
    kb: (stats.size / 1024).toFixed(2),
  });

  section("🎯 [DATOS TIPADOS ZOD]", result.data);

  section("📍 [VISUAL GROUNDING]", {
    fieldCount: Object.keys(result.fields).length,
    groundings: result.groundings.map((g) => ({
      field: g.field,
      value: g.value,
      pageIndex: g.pageIndex,
      bbox: g.bbox,
      confidence: g.confidence ?? 1,
    })),
  });

  section("⚖️ [INVARIANT REPORT]", {
    ok: result.invariants?.ok,
    confidenceScore: result.invariants?.confidenceScore,
    checks: result.invariants?.checks.map((c) => ({
      id: c.id,
      passed: c.passed,
      diff: c.diff,
      message: c.message,
    })),
  });

  section("ℹ️ [PROVENANCE]", result.provenance);
  section("🎚️ [CONFIDENCE]", result.confidence);

  if (!result.invariants?.ok) {
    console.log("\n⚠️  Invariants did not pass. Check the extraction output above.");
    process.exit(1);
  }

  console.log("\n✅ Live extraction completed successfully.");
}

main().catch((err) => {
  console.error("\n❌ Live test failed:", err);
  process.exit(1);
});
