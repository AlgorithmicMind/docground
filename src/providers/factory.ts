import type { VLMProvider } from "./types.js";
import { GeminiProvider } from "./gemini-provider.js";
import { OpenAIProvider } from "./openai-provider.js";
import { AnthropicProvider } from "./anthropic-provider.js";

export interface ProviderFactoryConfig {
  provider?: "gemini" | "openai" | "anthropic" | "custom";
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  /** Allow `http://` baseUrl ONLY for loopback hosts (`localhost`, `127.0.0.1`, `::1`). */
  allowInsecureBaseUrl?: boolean;
  /** Inject a custom VLM provider. */
  customVLM?: VLMProvider;
}

function detectProvider(): "gemini" | "openai" | "anthropic" {
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.OPENAI_API_KEY) return "openai";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  throw new Error(
    "No provider configured. Set one of GEMINI_API_KEY, OPENAI_API_KEY or ANTHROPIC_API_KEY, or pass a customVLM."
  );
}

export function resolveProvider(config: ProviderFactoryConfig = {}): VLMProvider {
  if (config.customVLM) return config.customVLM;

  const provider = config.provider ?? detectProvider();
  switch (provider) {
    case "gemini":
      return new GeminiProvider({ apiKey: config.apiKey, model: config.model });
    case "openai":
      return new OpenAIProvider({
        apiKey: config.apiKey,
        model: config.model,
        baseUrl: config.baseUrl,
        allowInsecureBaseUrl: config.allowInsecureBaseUrl,
      });
    case "anthropic":
      return new AnthropicProvider({ apiKey: config.apiKey, model: config.model });
    case "custom":
      throw new Error(
        'Provider "custom" requires a `customVLM` instance. Pass it in the constructor or in the call options.'
      );
    default:
      throw new Error(
        `Unsupported provider: ${provider}. Use "gemini", "openai", "anthropic" or pass a customVLM.`
      );
  }
}
