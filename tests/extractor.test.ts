import { describe, it, expect, vi, beforeAll } from "vitest";
import { z } from "zod";
import { DocumentExtractor, DocGroundError } from "../src/core/extractor.js";
import type { ExtractionParams, RawVLMResponse, VLMProvider } from "../src/providers/types.js";
import { createBlankImage } from "./fixtures.js";

const Invoice = z.object({
  invoiceNumber: z.string(),
  subtotal: z.number(),
  tax: z.number(),
  total: z.number(),
  items: z.array(
    z.object({
      description: z.string(),
      amount: z.number(),
    })
  ),
});

describe("DocumentExtractor", () => {
  let image: Awaited<ReturnType<typeof createBlankImage>>;

  beforeAll(async () => {
    image = await createBlankImage(800, 600);
  });

  it("extracts typed data and groundings using a custom VLM", async () => {
    const mockProvider: VLMProvider = {
      name: "mock",
      extract: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          data: {
            invoiceNumber: "INV-001",
            subtotal: 100,
            tax: 21,
            total: 121,
            items: [{ description: "A", amount: 100 }],
          },
          groundings: [
            {
              pageIndex: 0,
              field: "invoiceNumber",
              value: "INV-001",
              bbox: [0.1, 0.1, 0.2, 0.4],
              confidence: 0.98,
            },
          ],
        }),
        raw: null,
      } as RawVLMResponse),
    };

    const extractor = new DocumentExtractor({ customVLM: mockProvider });
    const result = await extractor.extract(image.buffer, Invoice, { tiling: "off" });

    expect(result.data.invoiceNumber).toBe("INV-001");
    expect(result.data.total).toBe(121);
    expect(result.groundings).toHaveLength(1);
    expect(result.fields.invoiceNumber?.bbox).toEqual([0.1, 0.1, 0.2, 0.4]);
    expect(result.confidence).toBeGreaterThan(0);
    expect(result.provenance.provider).toBe("mock");
    expect(result.provenance.tilesUsed).toBe(1);
  });

  it("runs invariants and returns a report", async () => {
    const mockProvider: VLMProvider = {
      name: "mock",
      extract: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          data: {
            invoiceNumber: "INV-002",
            subtotal: 100,
            tax: 21,
            total: 121,
            items: [{ description: "A", amount: 100 }],
          },
        }),
        raw: null,
      } as RawVLMResponse),
    };

    const extractor = new DocumentExtractor({ customVLM: mockProvider });
    const result = await extractor.extract(image.buffer, Invoice, {
      tiling: "off",
      prove: true,
      invariants: [
        { id: "balance", expression: "subtotal + tax === total" },
        { id: "items-total", expression: "sum(items.amount) === subtotal" },
      ],
    });

    expect(result.invariants?.ok).toBe(true);
    expect(result.invariants?.checks).toHaveLength(2);
  });

  it("auto-repairs when invariants fail", async () => {
    const responses: RawVLMResponse[] = [
      {
        text: JSON.stringify({
          data: {
            invoiceNumber: "INV-003",
            subtotal: 100,
            tax: 21,
            total: 120, // wrong
            items: [{ description: "A", amount: 100 }],
          },
        }),
        raw: null,
      },
      {
        text: JSON.stringify({
          data: {
            invoiceNumber: "INV-003",
            subtotal: 100,
            tax: 21,
            total: 121, // corrected
            items: [{ description: "A", amount: 100 }],
          },
        }),
        raw: null,
      },
    ];

    const mockProvider: VLMProvider = {
      name: "mock",
      extract: vi
        .fn()
        .mockImplementation(() => Promise.resolve(responses.shift() as RawVLMResponse)),
    };

    const extractor = new DocumentExtractor({ customVLM: mockProvider });
    const result = await extractor.extract(image.buffer, Invoice, {
      tiling: "off",
      prove: true,
      autoRepair: true,
      invariants: [{ id: "balance", expression: "subtotal + tax === total" }],
    });

    expect(mockProvider.extract).toHaveBeenCalledTimes(2);
    expect(result.data.total).toBe(121);
    expect(result.invariants?.ok).toBe(true);
    expect(result.provenance.repairs).toBe(1);
  });

  it("stitches multi-page tables returned by the VLM", async () => {
    const mockProvider: VLMProvider = {
      name: "mock",
      extract: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          data: {
            invoiceNumber: "INV-004",
            subtotal: 200,
            tax: 42,
            total: 242,
            items: [{ description: "A", amount: 200 }],
          },
          tables: [
            {
              pageIndex: 1,
              header: ["Item", "Qty"],
              rows: [["A", 1]],
              bbox: [0, 0, 0.4, 0.9],
            },
            {
              pageIndex: 2,
              header: ["Item", "Qty"],
              rows: [
                ["Item", "Qty"],
                ["B", 2],
              ],
              bbox: [0, 0, 0.4, 0.9],
            },
          ],
        }),
        raw: null,
      } as RawVLMResponse),
    };

    const extractor = new DocumentExtractor({ customVLM: mockProvider });
    const result = await extractor.extract(image.buffer, Invoice, { tiling: "off" });

    expect(result.tables).toHaveLength(1);
    expect(result.tables[0]?.rows).toEqual([
      ["A", 1],
      ["B", 2],
    ]);
  });

  it("supports tiling when the image exceeds tile limits", async () => {
    const largeImage = await createBlankImage(2000, 2000);
    const mockProvider: VLMProvider = {
      name: "mock",
      extract: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          data: {
            invoiceNumber: "INV-005",
            subtotal: 50,
            tax: 10.5,
            total: 60.5,
            items: [{ description: "A", amount: 50 }],
          },
        }),
        raw: null,
      } as RawVLMResponse),
    };

    const extractor = new DocumentExtractor({ customVLM: mockProvider });
    const result = await extractor.extract(largeImage.buffer, Invoice, {
      tiling: { maxTileWidth: 1024, maxTileHeight: 1024, overlap: 0.2 },
    });

    expect(result.provenance.tilesUsed).toBeGreaterThan(1);
    const call = (mockProvider.extract as ReturnType<typeof vi.fn>).mock.calls[0] as [ExtractionParams];
    expect(call[0].images.length).toBeGreaterThan(1);
  });

  it("throws a DocGroundError for an empty buffer", async () => {
    const extractor = new DocumentExtractor({
      customVLM: { name: "mock", extract: vi.fn() },
    });
    await expect(extractor.extract(Buffer.alloc(0), Invoice, { tiling: "off" })).rejects.toThrow(
      DocGroundError
    );
  });

  it("throws a DocGroundError for an unsupported input format", async () => {
    const extractor = new DocumentExtractor({
      customVLM: { name: "mock", extract: vi.fn() },
    });
    await expect(
      extractor.extract(Buffer.from("plain text, not an image"), Invoice, { tiling: "off" })
    ).rejects.toThrow(DocGroundError);
  });

  it("throws a DocGroundError for a missing file path", async () => {
    const extractor = new DocumentExtractor({
      customVLM: { name: "mock", extract: vi.fn() },
    });
    await expect(
      extractor.extract("this-file-does-not-exist-12345.pdf", Invoice, { tiling: "off" })
    ).rejects.toThrow(DocGroundError);
  });

  it("throws a helpful error when provider is custom without a customVLM", async () => {
    const extractor = new DocumentExtractor({ provider: "custom" });
    await expect(extractor.extract(image.buffer, Invoice, { tiling: "off" })).rejects.toThrow(
      /customVLM/
    );
  });
});
