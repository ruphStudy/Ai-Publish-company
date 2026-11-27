import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { OpenAiClientService } from '../../core/ai/openai-client.service';
import { aiWritingConfig } from '../ai-writing/config/ai-writing.config';

@Injectable()
export class BookFinalizationAiProvider {
  constructor(private readonly openAi: OpenAiClientService) {}

  providerKey() {
    return 'openai';
  }

  model(stage?: string) {
    return (stage === 'FINAL_QUALITY_EVALUATION' ? process.env.OPENAI_MODEL_FINAL_QUALITY : process.env.OPENAI_MODEL_FINALIZATION) || process.env.BOOK_FINALIZATION_OPENAI_MODEL || process.env.OPENAI_MODEL_DEFAULT || aiWritingConfig.openai.model;
  }

  parameters() {
    const timeoutMs = Math.max(
      this.numberConfig(process.env.BOOK_FINALIZATION_AI_TIMEOUT_MS, 1800000),
      this.numberConfig(process.env.OPENAI_REQUEST_TIMEOUT_MS, aiWritingConfig.openai.timeoutMs),
      1800000,
    );
    return {
      timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 1800000,
      structuredOutput: true,
    };
  }

  async generateJson(prompt: string, metadata?: { stage?: string; attempt?: number; bookId?: string; generationRequestId?: string }): Promise<Record<string, any>> {
    const response = await this.openAi.generate({
      prompt,
      model: this.model(metadata?.stage),
      apiKey: aiWritingConfig.openai.apiKey,
      baseUrl: aiWritingConfig.openai.baseUrl,
      timeoutMs: this.parameters().timeoutMs,
      stage: metadata?.stage,
      operation: metadata?.stage,
      bookId: metadata?.bookId,
      generationRequestId: metadata?.generationRequestId,
      attempt: metadata?.attempt,
    });
    try {
      const parsed = JSON.parse(response.content) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Provider output must be a JSON object');
      return { ...(parsed as Record<string, unknown>), providerMetadata: { provider: response.provider, model: response.model, usage: response.usage, estimatedCost: response.estimatedCost, requestId: response.requestId } };
    } catch (error) {
      throw new ServiceUnavailableException(error instanceof Error ? `Malformed finalization provider output: ${error.message}` : 'Malformed finalization provider output');
    }
  }

  private numberConfig(value: string | undefined, fallback: number) {
    const parsed = Number(value ?? fallback);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }
}
