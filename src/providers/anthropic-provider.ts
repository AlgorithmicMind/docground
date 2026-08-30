import Anthropic from "@anthropic-ai/sdk";
import type { ExtractionParams, RawVLMResponse, VLMProvider } from "./types.js";

export interface AnthropicProviderConfig {
  apiKey?: string;
  model?: string;
}

const TOOL_NAME = "extract_document";

export class AnthropicProvider implements VLMProvider {
  readonly name = "anthropic";
  private client: Anthropic;
  private model: string;

  constructor(config: AnthropicProviderConfig = {}) {
    const apiKey = config.apiKey ?? process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error("AnthropicProvider requires an apiKey or ANTHROPIC_API_KEY env variable.");
    }
    this.client = new Anthropic({ apiKey });
    this.model = config.model ?? process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5";
  }

  async extract(params: ExtractionParams): Promise<RawVLMResponse> {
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

    const tools: Anthropic.Tool[] = params.schema
      ? [
          {
            name: TOOL_NAME,
            description: "Extract structured information from the provided document.",
            input_schema: params.schema as Anthropic.Tool.InputSchema,
          },
        ]
      : [];

    const message = await this.client.messages.create({
      model: this.model,
      max_tokens: params.maxTokens ?? 4096,
      temperature: params.temperature ?? 0,
      messages: [{ role: "user", content }],
      tools,
      tool_choice: { type: "tool", name: TOOL_NAME },
    });

    const toolUse = message.content.find(
      (block): block is Anthropic.ToolUseBlock => block.type === "tool_use"
    );

    const text = toolUse ? JSON.stringify(toolUse.input) : "";

    return { text, raw: message };
  }
}
