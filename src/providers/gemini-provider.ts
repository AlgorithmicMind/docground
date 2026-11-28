import type { GoogleGenAI, GenerateContentConfig, Schema } from "@google/genai";
import type { ExtractionParams, PageImage, RawVLMResponse, VLMProvider } from "./types.js";
import { toGeminiSDKSchema } from "../compiler/zod-compiler.js";

export interface GeminiProviderConfig {
  apiKey?: string;
  model?: string;
  /** Optional pre-configured GoogleGenAI client (useful for testing). */
  client?: GoogleGenAI;
}

function toGeminiPart(img: PageImage) {
  return {
    inlineData: {
      mimeType: img.mimeType,
      data: img.base64,
    },
  };
}

export class GeminiProvider implements VLMProvider {
  readonly name = "gemini";
  private client?: GoogleGenAI;
  private apiKey?: string;
  private model: string;

  constructor(config: GeminiProviderConfig = {}) {
    const apiKey = config.apiKey ?? process.env.GEMINI_API_KEY;
    if (!apiKey && !config.client) {
      throw new Error("GeminiProvider requires an apiKey or GEMINI_API_KEY env variable.");
    }
    this.apiKey = apiKey;
    this.client = config.client;
    this.model = config.model ?? process.env.GEMINI_MODEL ?? "gemini-3.7-flash";
  }

  private async getClient(): Promise<GoogleGenAI> {
    if (this.client) return this.client;
    let GoogleGenAIClass: typeof GoogleGenAI;
    try {
      const mod = await import("@google/genai");
      GoogleGenAIClass = mod.GoogleGenAI;
    } catch (err) {
      throw new Error(
        'The "@google/genai" package is required for GeminiProvider. Install it with: npm install @google/genai',
        { cause: err }
      );
    }
    this.client = new GoogleGenAIClass({ apiKey: this.apiKey });
    return this.client;
  }

  async extract(params: ExtractionParams): Promise<RawVLMResponse> {
    const client = await this.getClient();
    const parts: Record<string, unknown>[] = [{ text: params.prompt }];
    for (const img of params.images) {
      parts.push(toGeminiPart(img));
    }

    const config: GenerateContentConfig = {
      responseMimeType: params.responseMimeType ?? "application/json",
      maxOutputTokens: params.maxTokens,
      temperature: params.temperature,
      seed: params.seed,
    };

    if (params.systemInstruction) {
      config.systemInstruction = params.systemInstruction;
    }

    if (params.schema) {
      config.responseSchema = toGeminiSDKSchema(params.schema) as unknown as Schema;
    }

    const response = await client.models.generateContent({
      model: this.model,
      contents: [{ role: "user", parts }],
      config,
    });

    const text =
      (response as { text?: string }).text ??
      response.candidates?.[0]?.content?.parts?.map((p) => (p as { text?: string }).text).join("") ??
      "";

    return { text, raw: response };
  }
}
