import OpenAI from "openai";
import type { ExtractionParams, RawVLMResponse, VLMProvider } from "./types.js";

export interface OpenAIProviderConfig {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

export class OpenAIProvider implements VLMProvider {
  readonly name = "openai";
  private client: OpenAI;
  private model: string;

  constructor(config: OpenAIProviderConfig = {}) {
    const apiKey = config.apiKey ?? process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error("OpenAIProvider requires an apiKey or OPENAI_API_KEY env variable.");
    }
    this.client = new OpenAI({ apiKey, baseURL: config.baseUrl });
    this.model = config.model ?? process.env.OPENAI_MODEL ?? "gpt-5.6-luna";
  }

  async extract(params: ExtractionParams): Promise<RawVLMResponse> {
    const content: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [
      { type: "text", text: params.prompt },
    ];

    for (const img of params.images) {
      content.push({
        type: "image_url",
        image_url: {
          url: `data:${img.mimeType};base64,${img.base64}`,
        },
      });
    }

    const body: OpenAI.Chat.Completions.ChatCompletionCreateParams = {
      model: this.model,
      messages: [{ role: "user", content }],
      max_tokens: params.maxTokens ?? 4096,
      temperature: params.temperature ?? 0,
      seed: params.seed,
    };

    if (params.schema) {
      body.response_format = {
        type: "json_schema",
        json_schema: {
          name: "extraction",
          strict: true,
          schema: params.schema,
        },
      };
    }

    const completion = await this.client.chat.completions.create(body);
    const text = completion.choices[0]?.message?.content ?? "";

    return { text, raw: completion };
  }
}
