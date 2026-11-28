import { describe, it, expect, beforeEach, vi } from "vitest";
import { GeminiProvider } from "../src/providers/gemini-provider.js";
import { OpenAIProvider } from "../src/providers/openai-provider.js";
import { AnthropicProvider } from "../src/providers/anthropic-provider.js";
import { resolveProvider } from "../src/providers/factory.js";

const expectedSchema = {
  type: "object",
  properties: {
    invoiceNumber: { type: "string" },
    total: { type: "number" },
  },
  required: ["invoiceNumber", "total"],
};

function firstCall(spy: { mock: { calls: unknown[] } }): Record<string, unknown> {
  const call = spy.mock.calls[0] as unknown[];
  return (call[0] ?? {}) as Record<string, unknown>;
}

describe("providers", () => {
  describe("GeminiProvider", () => {
    it("sends the correct responseMimeType, systemInstruction, and native schema", async () => {
      const generateContent = vi.fn().mockResolvedValue({
        text: JSON.stringify({ invoiceNumber: "001", total: 100 }),
      });
      const provider = new GeminiProvider({
        apiKey: "test",
        model: "gemini-2.5-flash",
        client: { models: { generateContent } } as never,
      });

      await provider.extract({
        images: [{ mimeType: "image/png", base64: "iVBORw0KGgo=", width: 100, height: 100 }],
        systemInstruction: "System directive",
        prompt: "Extract",
        schema: expectedSchema,
        responseMimeType: "application/json",
      });

      const params = firstCall(generateContent);
      expect(params.model).toBe("gemini-2.5-flash");
      const config = (params.config as Record<string, unknown>) ?? {};
      expect(config.responseMimeType).toBe("application/json");
      expect(config.systemInstruction).toBe("System directive");
      const schema = (config.responseSchema as Record<string, unknown>) ?? {};
      expect(schema.type).toBe("OBJECT");
      expect(schema.properties).toBeDefined();
    });
  });

  describe("OpenAIProvider", () => {
    it("sends strict json_schema response_format with system message and image_url content", async () => {
      const create = vi.fn().mockResolvedValue({
        choices: [{ message: { content: JSON.stringify({ invoiceNumber: "002", total: 200 }) } }],
      });
      const provider = new OpenAIProvider({
        apiKey: "test",
        model: "gpt-4o",
        client: { chat: { completions: { create } } } as never,
      });

      await provider.extract({
        images: [{ mimeType: "image/png", base64: "iVBORw0KGgo=", width: 100, height: 100 }],
        systemInstruction: "System directive",
        prompt: "Extract",
        schema: expectedSchema,
      });

      const body = firstCall(create);
      const responseFormat = (body.response_format as Record<string, unknown>) ?? {};
      expect(responseFormat.type).toBe("json_schema");
      const messages = (body.messages as Array<Record<string, unknown>>) ?? [];
      expect(messages[0]).toEqual({ role: "system", content: "System directive" });
      const content = messages[1]?.content as Array<{ type: string; image_url?: { url: string } }>;
      const imagePart = content?.find((c) => c.type === "image_url");
      expect(imagePart?.image_url?.url).toMatch(/^data:image\/png;base64,/);
    });
  });

  describe("AnthropicProvider", () => {
    it("sends a single extract_document tool with the schema as input_schema", async () => {
      const create = vi.fn().mockResolvedValue({
        content: [
          {
            type: "tool_use",
            id: "tu_1",
            name: "extract_document",
            input: { invoiceNumber: "003", total: 300 },
          },
        ],
      });
      const provider = new AnthropicProvider({
        apiKey: "test",
        model: "claude-sonnet-4-20250514",
        client: { messages: { create } } as never,
      });

      await provider.extract({
        images: [{ mimeType: "image/png", base64: "iVBORw0KGgo=", width: 100, height: 100 }],
        systemInstruction: "System directive",
        prompt: "Extract",
        schema: expectedSchema,
      });

      const body = firstCall(create);
      expect(body.system).toBe("System directive");
      expect(body.tool_choice).toEqual({ type: "tool", name: "extract_document" });
      const tools = (body.tools as Array<Record<string, unknown>>) ?? [];
      expect(tools).toHaveLength(1);
      expect(tools[0]?.name).toBe("extract_document");
      expect(tools[0]?.input_schema).toEqual(expectedSchema);
    });

    it("omits tools and tool_choice when schema is not provided", async () => {
      const create = vi.fn().mockResolvedValue({
        content: [{ type: "text", text: "plain response" }],
      });
      const provider = new AnthropicProvider({
        apiKey: "test",
        model: "claude-sonnet-4-20250514",
        client: { messages: { create } } as never,
      });

      const res = await provider.extract({
        images: [{ mimeType: "image/png", base64: "iVBORw0KGgo=", width: 100, height: 100 }],
        prompt: "Describe",
      });

      const body = firstCall(create);
      expect(body.tools).toBeUndefined();
      expect(body.tool_choice).toBeUndefined();
      expect(res.text).toBe("plain response");
    });
  });

  describe("factory", () => {
    const OLD_ENV = process.env;

    beforeEach(() => {
      vi.resetModules();
      process.env = { ...OLD_ENV };
      delete process.env.GEMINI_API_KEY;
      delete process.env.OPENAI_API_KEY;
      delete process.env.ANTHROPIC_API_KEY;
    });

    it("selects the provider based on env variables", () => {
      process.env.OPENAI_API_KEY = "sk-test";
      const provider = resolveProvider();
      expect(provider.name).toBe("openai");
    });

    it("uses an explicit custom provider", () => {
      const custom = { name: "custom", extract: vi.fn() } as const;
      const provider = resolveProvider({ customVLM: custom });
      expect(provider.name).toBe("custom");
    });
  });
});
