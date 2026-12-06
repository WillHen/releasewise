/**
 * AIProvider factory. Given a resolved config and API key, returns the
 * right adapter. This is the only place the real SDK clients are
 * imported and constructed — every other file in the codebase talks to
 * the narrow `AIProvider` interface (see `types.ts`).
 */
import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';

import type { AIProvider } from '../../types.ts';
import type { Config } from '../config.ts';
import { createAnthropicProvider, type AnthropicClient } from './anthropic.ts';
import { createGeminiProvider, type GeminiClient } from './gemini.ts';
import { createOpenAIProvider, type OpenAIClient } from './openai.ts';

export interface GetProviderOptions {
  /** Fully-resolved config (defaults applied). */
  config: Config;
  /** API key for `config.ai.provider`, already resolved from env/flag/file. */
  apiKey: string;
  /** Inject a pre-built client (tests). */
  anthropicClient?: AnthropicClient;
  openaiClient?: OpenAIClient;
  geminiClient?: GeminiClient;
}

/**
 * Constructor options for the real Anthropic client.
 *
 * `ai.baseUrl` is forwarded so users routing through a private /
 * approved Anthropic gateway (e.g. an internal proxy or a Bedrock-style
 * endpoint mirror) can keep diffs inside their network boundary instead
 * of hitting api.anthropic.com.
 *
 * @anthropic-ai/sdk >= 1.0 sends the key as `Authorization: Bearer`
 * rather than `X-Api-Key`. api.anthropic.com accepts either, but a
 * gateway may only read `X-Api-Key`, so when a custom base URL is set we
 * keep sending the key there (and suppress `Authorization`) — the same
 * wire format as SDK 0.x.
 */
export function anthropicClientOptions(
  apiKey: string,
  baseUrl: string | undefined,
): ConstructorParameters<typeof Anthropic>[0] {
  if (!baseUrl) return { apiKey };
  return {
    apiKey,
    baseURL: baseUrl,
    defaultHeaders: { 'X-Api-Key': apiKey, Authorization: null },
  };
}

/**
 * Constructor options for the real Gemini client.
 *
 * @google/genai 3.x defaults the Gemini Developer API to `v1`, where
 * preview models and the `-latest` aliases are unavailable. Pin
 * `v1beta` (the 2.x default) so every model that worked before still
 * does.
 */
export function geminiClientOptions(
  apiKey: string,
  baseUrl: string | undefined,
): ConstructorParameters<typeof GoogleGenAI>[0] {
  return {
    apiKey,
    apiVersion: 'v1beta',
    ...(baseUrl ? { httpOptions: { baseUrl } } : {}),
  };
}

/** Groq's OpenAI-compatible API base URL. */
const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

export function getProvider(opts: GetProviderOptions): AIProvider {
  const { config, apiKey } = opts;
  const providerName = config.ai.provider;

  switch (providerName) {
    case 'anthropic': {
      const client =
        opts.anthropicClient ??
        (new Anthropic(
          anthropicClientOptions(apiKey, config.ai.baseUrl),
        ) as unknown as AnthropicClient);
      return createAnthropicProvider({
        client,
        model: config.ai.model,
      });
    }
    case 'openai': {
      const client =
        opts.openaiClient ??
        (new OpenAI({
          apiKey,
          baseURL: config.ai.baseUrl,
        }) as unknown as OpenAIClient);
      return createOpenAIProvider({
        client,
        model: config.ai.model,
      });
    }
    case 'groq': {
      // Groq exposes an OpenAI-compatible API, so we reuse the OpenAI
      // SDK client (and the openaiClient test injection field).
      const client =
        opts.openaiClient ??
        (new OpenAI({
          apiKey,
          baseURL: config.ai.baseUrl ?? GROQ_BASE_URL,
        }) as unknown as OpenAIClient);
      return createOpenAIProvider({
        client,
        model: config.ai.model,
        providerName: 'groq',
      });
    }
    case 'gemini': {
      // `generateContent` lives on the `.models` sub-module of a
      // GoogleGenAI instance (`ai.models.generateContent(...)`), NOT on
      // the instance itself. Pass `.models` so the adapter's
      // `client.generateContent(...)` call resolves to a real function.
      const client =
        opts.geminiClient ??
        (new GoogleGenAI(geminiClientOptions(apiKey, config.ai.baseUrl))
          .models as unknown as GeminiClient);
      return createGeminiProvider({
        client,
        model: config.ai.model,
      });
    }
  }
}
