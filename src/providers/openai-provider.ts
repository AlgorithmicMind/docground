import type OpenAI from "openai";
import type { ExtractionParams, RawVLMResponse, VLMProvider } from "./types.js";

export interface OpenAIProviderConfig {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  /** Allow `http://` baseUrl ONLY for loopback hosts (`localhost`, `127.0.0.1`, `::1`). */
  allowInsecureBaseUrl?: boolean;
  /** Optional pre-configured OpenAI client (useful for testing or custom transports). */
  client?: OpenAI;
}

function validateBaseUrl(
  rawUrl: string,
  allowInsecure = false
): { url: string; hostname: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid baseUrl: must be a valid URL.");
  }

  if (parsed.username || parsed.password) {
    throw new Error("Invalid baseUrl: embedded credentials are not allowed.");
  }

  const host = parsed.hostname.toLowerCase();
  const isHttps = parsed.protocol === "https:";
  const isLoopbackHttp =
    allowInsecure &&
    parsed.protocol === "http:" &&
    (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]");

  if (!isHttps && !isLoopbackHttp) {
    throw new Error(
      'Invalid baseUrl: only "https:" URLs are allowed (pass allowInsecureBaseUrl: true for local loopback http endpoints).'
    );
  }

  return { url: parsed.toString(), hostname: host };
}

export class OpenAIProvider implements VLMProvider {
  readonly name = "openai";
  private client?: OpenAI;
  private apiKey?: string;
  private baseUrl?: string;
  private model: string;

  constructor(config: OpenAIProviderConfig = {}) {
    let validatedBaseUrl: { url: string; hostname: string } | undefined;
    if (config.baseUrl !== undefined) {
      validatedBaseUrl = validateBaseUrl(config.baseUrl, config.allowInsecureBaseUrl);
      this.baseUrl = validatedBaseUrl.url;
    }

    const isCustomHost =
      validatedBaseUrl !== undefined && validatedBaseUrl.hostname !== "api.openai.com";

    if (isCustomHost) {
      // Never forward process.env.OPENAI_API_KEY implicitly to third-party/custom hosts.
      if (!config.apiKey && !config.client) {
        throw new Error(
          "OpenAIProvider requires an explicit apiKey when using a custom baseUrl."
        );
      }
      this.apiKey = config.apiKey;
    } else {
      const apiKey = config.apiKey ?? process.env.OPENAI_API_KEY;
      if (!apiKey && !config.client) {
        throw new Error("OpenAIProvider requires an apiKey or OPENAI_API_KEY env variable.");
      }
      this.apiKey = apiKey;
    }

    this.client = config.client;
    this.model = config.model ?? process.env.OPENAI_MODEL ?? "gpt-5.6-luna";
  }

  private async getClient(): Promise<OpenAI> {
    if (this.client) return this.client;
    let OpenAIClient: typeof OpenAI;
    try {
      const mod = await import("openai");
      OpenAIClient = mod.default;
    } catch (err) {
      throw new Error(
        'The "openai" package is required for OpenAIProvider. Install it with: npm install openai',
        { cause: err }
      );
    }
    this.client = new OpenAIClient({ apiKey: this.apiKey, baseURL: this.baseUrl });
    return this.client;
  }

  async extract(params: ExtractionParams): Promise<RawVLMResponse> {
    const client = await this.getClient();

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

    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];
    if (params.systemInstruction) {
      messages.push({ role: "system", content: params.systemInstruction });
    }
    messages.push({ role: "user", content });

    const body: OpenAI.Chat.Completions.ChatCompletionCreateParams = {
      model: this.model,
      messages,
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

    const completion = await client.chat.completions.create(body);
    const text = completion.choices[0]?.message?.content ?? "";

    return { text, raw: completion };
  }
}
