import { GoogleGenAI, type GenerateContentConfig, type Schema } from "@google/genai";
import type { ExtractionParams, PageImage, RawVLMResponse, VLMProvider } from "./types.js";
import { toGeminiSDKSchema } from "../compiler/zod-compiler.js";

export interface GeminiProviderConfig {
  apiKey?: string;
  model?: string;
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
  private client: GoogleGenAI;
  private model: string;

  constructor(config: GeminiProviderConfig = {}) {
    const apiKey = config.apiKey ?? process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GeminiProvider requires an apiKey or GEMINI_API_KEY env variable.");
    }
    this.client = new GoogleGenAI({ apiKey });
    this.model = config.model ?? process.env.GEMINI_MODEL ?? "gemini-3.7-flash";
  }

  async extract(params: ExtractionParams): Promise<RawVLMResponse> {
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

    if (params.schema) {
      config.responseSchema = toGeminiSDKSchema(params.schema) as unknown as Schema;
    }

    const response = await this.client.models.generateContent({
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
