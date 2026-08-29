# docground

> **Extract with sight. Prove with math.**

[![CI](https://github.com/docground/docground/actions/workflows/ci.yml/badge.svg)](https://github.com/docground/docground/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/docground.svg)](https://www.npmjs.com/package/docground)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

`docground` is a TypeScript SDK that extracts structured data from documents using **multimodal vision-language models**. Define your output as a [Zod](https://zod.dev) schema, pass a PNG, JPEG or a real **PDF**, and receive typed data, per-field visual groundings, extracted tables, and optional invariant checks.

---

## One-line demo

```ts
import { z } from "zod";
import { DocumentExtractor } from "docground";

const Invoice = z.object({ invoiceNumber: z.string(), total: z.number() });
const result = await new DocumentExtractor().extract("invoice.pdf", Invoice, {
  provider: "gemini",
  prove: true,
  invariants: [{ id: "balance", expression: "subtotal + tax === total" }],
});
```

You get `result.data`, `result.groundings`, `result.tables`, `result.invariants` and `result.provenance`.

---

## Why docground?

| Capability | Classic OCR | docground |
|---|---|---|
| Schema-guaranteed output | ❌ | ✅ via Zod |
| Native PDF multimodal input | ❌ | ✅ (Gemini, Anthropic) |
| Per-field visual grounding | ❌ | ✅ `[ymin, xmin, ymax, xmax]` |
| Multi-page table stitching | ❌ | ✅ across tiles & pages |
| Invariant checks / auto-repair | ❌ | ✅ built-in math engine |
| Provider switch (Gemini/OpenAI/Anthropic) | ❌ | ✅ one-line |

---

## Architecture

```
┌─────────────┐      ┌──────────────┐      ┌─────────────────┐
│   Input     │      │  Document    │      │   VLM Provider  │
│ PNG/JPG/PDF │─────▶│  Extractor   │─────▶│ Gemini / OpenAI │
└─────────────┘      └──────┬───────┘      │    / Anthropic  │
                            │              └────────┬────────┘
                            │                       │
              ┌─────────────┼─────────────┐         │
              │             │             │         │
              ▼             ▼             ▼         │
       ┌──────────┐  ┌──────────┐  ┌──────────┐     │
       │  Tiler   │  │  Cutter  │  │ Invariant│◀────┘
       └──────────┘  │ (sharp)  │  │  Engine  │
                     └──────────┘  └────┬─────┘
                                        │
                                        ▼
                              ┌─────────────────┐
                              │  Table Stitcher │
                              └─────────────────┘
```

---

## Installation

```bash
npm install docground
# or
yarn add docground
# or
pnpm add docground
```

---

## Quick start

```ts
import { z } from "zod";
import { DocumentExtractor } from "docground";

const LabReport = z.object({
  patientName: z.string(),
  biomarkers: z.array(
    z.object({ marker: z.string(), value: z.number(), unit: z.string() })
  ),
});

const result = await new DocumentExtractor().extract(
  "lab-report.pdf",
  LabReport,
  { provider: "gemini" }
);

console.log(result.data);
console.log(result.groundings);
```

---

## Public API Reference

### `new DocumentExtractor(config?)`

Creates an extractor with an optional default provider.

```ts
new DocumentExtractor({
  provider: "gemini",
  apiKey: process.env.GEMINI_API_KEY,
  model: "gemini-3.1-flash-lite",
});
```

### `extract(input, schema, options?)`

Extracts structured data from a file path, `Buffer`, `Uint8Array` or data URI.

| Option | Description |
|---|---|
| `provider` | `gemini`, `openai`, `anthropic` or `custom` |
| `model` | Model ID; falls back to provider default |
| `apiKey` | API key override |
| `prove` | Enable invariant checks |
| `invariants` | Array of `{ id, expression, tolerance? }` checks |
| `autoRepair` | Re-run extraction when invariants fail |
| `tiling` | `auto`, `off`, or explicit `TileOptions` |
| `prompt` | Extra instructions for the model |
| `maxTokens` | Max output tokens |
| `temperature` | Sampling temperature |
| `seed` | Deterministic seed |
| `onProgress` | Progress callback `(p) => void` |

### `ExtractionResult<T>`

| Field | Description |
|---|---|
| `data: T` | Typed payload (parsed with your Zod schema) |
| `confidence: number` | Global confidence in `[0, 1]` |
| `fields` | Per-field value + confidence + bbox |
| `tables` | Extracted and stitched tables |
| `groundings` | Visual grounding records |
| `invariants` | Invariant report when `prove: true` |
| `provenance` | Provider, model, duration, tiles used, repairs |

### Invariants

Use plain JavaScript expressions with comparisons or aggregates:

```ts
invariants: [
  { id: "balance", expression: "subtotal + tax === total" },
  { id: "items_sum", expression: "sum(items.lineTotal) === subtotal" },
  { id: "vat_positive", expression: "tax > 0" },
];
```

---

## Supported providers & formats

| Provider | Images | PDFs | Notes |
|---|---|---|---|
| Gemini | ✅ | ✅ Native | Send `application/pdf` inline |
| Anthropic | ✅ | ✅ Native | Document block with `application/pdf` |
| OpenAI | ✅ | ❌ | Convert PDF to images before sending |
| Custom | ✅ | ✅ | Implement `VLMProvider` interface |

---

## Environment variables

Create a `.env` file from `.env.example`:

```bash
GEMINI_API_KEY=...
OPENAI_API_KEY=...
ANTHROPIC_API_KEY=...

# Optional model overrides
GEMINI_MODEL=gemini-3.1-flash-lite
OPENAI_MODEL=gpt-5.6-luna
ANTHROPIC_MODEL=claude-opus-5
```

---

## Examples

```bash
npx tsx examples/01_invoice_with_grounding.ts
npx tsx examples/02_clinical_lab_report.ts
npx tsx examples/03_legal_pdf_extraction.ts
```

---

## Development

```bash
npm install
npm run generate:fixtures
npm run typecheck
npm run test
npm run build
```

---

## License

MIT © DocGround
