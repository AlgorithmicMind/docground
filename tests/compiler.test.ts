import { describe, it, expect } from "vitest";
import { z } from "zod";
import { compileZodToGeminiSchema } from "../src/compiler/zod-compiler.js";

describe("compileZodToGeminiSchema", () => {
  it("compiles a primitive schema", () => {
    const schema = z.object({
      name: z.string(),
      age: z.number(),
      active: z.boolean(),
    });

    const geminiSchema = compileZodToGeminiSchema(schema);

    expect(geminiSchema.type).toBe("object");
    expect(geminiSchema.properties).toMatchObject({
      name: { type: "string" },
      age: { type: "number" },
      active: { type: "boolean" },
    });
    expect(geminiSchema.required).toContain("name");
    expect(geminiSchema.required).toContain("age");
    expect(geminiSchema.required).toContain("active");
  });

  it("compiles nested objects", () => {
    const schema = z.object({
      user: z.object({
        id: z.number(),
        email: z.string(),
      }),
    });

    const geminiSchema = compileZodToGeminiSchema(schema);

    expect(geminiSchema.type).toBe("object");
    expect(geminiSchema.properties).toHaveProperty("user");
    expect(geminiSchema.properties).toMatchObject({
      user: {
        type: "object",
        properties: {
          id: { type: "number" },
          email: { type: "string" },
        },
        required: ["id", "email"],
      },
    });
  });

  it("compiles arrays", () => {
    const schema = z.object({
      tags: z.array(z.string()),
    });

    const geminiSchema = compileZodToGeminiSchema(schema);

    expect(geminiSchema.properties).toMatchObject({
      tags: {
        type: "array",
        items: { type: "string" },
      },
    });
  });

  it("compiles optional fields", () => {
    const schema = z.object({
      title: z.string(),
      subtitle: z.string().optional(),
    });

    const geminiSchema = compileZodToGeminiSchema(schema);

    expect(geminiSchema.properties).toHaveProperty("subtitle");
    expect(geminiSchema.required).toContain("title");
    expect(geminiSchema.required).not.toContain("subtitle");
  });

  it("compiles enums", () => {
    const schema = z.object({
      status: z.enum(["pending", "paid", "overdue"]),
    });

    const geminiSchema = compileZodToGeminiSchema(schema);

    expect(geminiSchema.properties).toMatchObject({
      status: {
        type: "string",
        enum: ["pending", "paid", "overdue"],
      },
    });
  });

  it("compiles complex nested schemas with arrays of objects", () => {
    const schema = z.object({
      invoice: z.object({
        lines: z.array(
          z.object({
            description: z.string(),
            amount: z.number(),
          })
        ),
        total: z.number(),
      }),
    });

    const geminiSchema = compileZodToGeminiSchema(schema);

    expect(geminiSchema.properties).toMatchObject({
      invoice: {
        type: "object",
        properties: {
          lines: {
            type: "array",
            items: {
              type: "object",
              properties: {
                description: { type: "string" },
                amount: { type: "number" },
              },
              required: ["description", "amount"],
            },
          },
          total: { type: "number" },
        },
        required: ["lines", "total"],
      },
    });
  });
});
