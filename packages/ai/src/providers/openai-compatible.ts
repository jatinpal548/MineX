/**
 * LLM provider for any OpenAI-compatible chat completions API (Groq, OpenAI).
 * Server-only: the API key is read by the caller from server env and never
 * reaches a browser or the mobile bundle.
 */
import type { LlmCompletionRequest, LlmCompletionResponse, LlmProvider } from '../types';

export class OpenAiCompatibleLlmProvider implements LlmProvider {
  constructor(
    readonly name: string,
    readonly model: string,
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  async complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        messages: request.messages,
        temperature: request.temperature ?? 0.2,
        max_tokens: request.maxTokens ?? 700,
        ...(request.json ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) throw new Error(`${this.name} completion failed (HTTP ${response.status})`);
    const data = (await response.json()) as {
      model?: string;
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    return {
      text: data.choices?.[0]?.message?.content ?? '',
      model: data.model ?? this.model,
      usage: {
        promptTokens: data.usage?.prompt_tokens,
        completionTokens: data.usage?.completion_tokens,
        totalTokens: data.usage?.total_tokens,
      },
    };
  }
}

export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
export const OPENAI_BASE_URL = 'https://api.openai.com/v1';
