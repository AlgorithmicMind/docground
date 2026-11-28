import type Anthropic from "@anthropic-ai/sdk";
import type { ExtractionParams, RawVLMResponse, VLMProvider } from "./types.js";

export interface AnthropicProviderConfig {
  apiKey?: string;
  model?: string;
  /** Optional pre-configured Anthropic client (useful for testing). */
  client?: Anthropic;
}

const TOOL_NAME = "extract_document";

export class AnthropicProvider implements VLMProvider {
  readonly name = "anthropic";
  private client?: Anthropic;
  private apiKey?: string;
  private model: string;

  constructor(config: AnthropicProviderConfig = {}) {
    const apiKey = config.apiKey ?? process.env.ANTHROPIC_API_KEY;
    if (!apiKey && !config.client) {
      throw new Error("AnthropicProvider requires an apiKey or ANTHROPIC_API_KEY env variable.");
    }
    this.apiKey = apiKey;
    this.client = config.client;
    this.model = config.model ?? process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5";
  }

  private async getClient(): Promise<Anthropic> {
    if (this.client) return this.client;
    let AnthropicClient: typeof Anthropic;
    try {
      const mod = await import("@anthropic-ai/sdk");
      AnthropicClient = mod.default;
    } catch (err) {
      throw new Error(
        'The "@anthropic-ai/sdk" package is required for AnthropicProvider. Install it with: npm install @anthropic-ai/sdk',
        { cause: err }
      );
    }
    this.client = new AnthropicClient({ apiKey: this.apiKey });
    return this.client;
  }

  async extract(params: ExtractionParams): Promise<RawVLMResponse> {
    const client = await this.getClient();
    const content: Anthropic.ContentBlockParam[] = [{ type: "text", text: params.prompt }];

    for (const img of params.images) {
      if (img.mimeType === "application/pdf") {
        const documentBlock = {
          type: "document" as const,
          source: {
            type: "base64" as const,
            media_type: "application/pdf" as const,
            data: img.base64,
          },
        };
        content.push(documentBlock as unknown as Anthropic.ContentBlockParam);
      } else {
        content.push({
          type: "image",
          source: {
            type: "base64",
            media_type: img.mimeType as "image/png" | "image/jpeg" | "image/webp" | "image/gif",
            data: img.base64,
          },
        });
      }
    }

    const requestParams: Anthropic.MessageCreateParamsNonStreaming = {
      model: this.model,
      max_tokens: params.maxTokens ?? 4096,
      temperature: params.temperature ?? 0,
      messages: [{ role: "user", content }],
    };

    if (params.systemInstruction) {
      requestParams.system = params.systemInstruction;
    }

    if (params.schema) {
      requestParams.tools = [
        {
          name: TOOL_NAME,
          description: "Extract structured information from the provided document.",
          input_schema: params.schema as Anthropic.Tool.InputSchema,
        },
      ];
      requestParams.tool_choice = { type: "tool", name: TOOL_NAME };
    }

    const message = await client.messages.create(requestParams);

    if (params.schema) {
      const toolUse = message.content.find(
        (block): block is Anthropic.ToolUseBlock => block.type === "tool_use"
      );
      const text = toolUse ? JSON.stringify(toolUse.input) : "";
      return { text, raw: message };
    }

    const text = message.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("");

    return { text, raw: message };
  }
}
