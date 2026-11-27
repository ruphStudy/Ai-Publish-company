import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { OpenAiClientService } from '../../core/ai/openai-client.service';
import { aiWritingConfig } from '../ai-writing/config/ai-writing.config';

@Injectable()
export class BookWritingAiProvider {
  constructor(private readonly openAi: OpenAiClientService) {}

  providerKey() {
    return 'openai';
  }

  model(operation?: string) {
    const review = operation?.includes('SELF_REVIEW') || operation?.includes('REVIEW');
    return (review ? process.env.OPENAI_MODEL_CHAPTER_REVIEW : process.env.OPENAI_MODEL_CHAPTER_WRITING) || process.env.BOOK_WRITING_OPENAI_MODEL || process.env.OPENAI_MODEL_DEFAULT || aiWritingConfig.openai.model;
  }

  parameters() {
    const timeoutMs = Math.max(
      this.numberConfig(process.env.BOOK_WRITING_AI_TIMEOUT_MS, 1800000),
      this.numberConfig(process.env.OPENAI_REQUEST_TIMEOUT_MS, aiWritingConfig.openai.timeoutMs),
      1800000,
    );
    return {
      timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 1800000,
      structuredOutput: true,
    };
  }

  async generateJson(prompt: string, metadata?: { stage?: string; attempt?: number; bookId?: string; generationRequestId?: string; chapterKey?: string }): Promise<Record<string, unknown>> {
    const response = await this.openAi.generate({
      prompt,
      model: this.model(metadata?.stage),
      apiKey: aiWritingConfig.openai.apiKey,
      baseUrl: aiWritingConfig.openai.baseUrl,
      timeoutMs: this.parameters().timeoutMs,
      stage: metadata?.stage,
      operation: metadata?.stage?.split(':').at(-1),
      bookId: metadata?.bookId,
      generationRequestId: metadata?.generationRequestId,
      chapterKey: metadata?.chapterKey,
      attempt: metadata?.attempt,
    });
    try {
      const parsed = this.parseJsonObject(response.content);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Provider output must be a JSON object');
      return {
        ...(parsed as Record<string, unknown>),
        providerMetadata: { provider: response.provider, model: response.model, usage: response.usage, estimatedCost: response.estimatedCost, requestId: response.requestId },
      };
    } catch (error) {
      throw new ServiceUnavailableException(error instanceof Error ? `Malformed chapter provider output: ${error.message}` : 'Malformed chapter provider output');
    }
  }

  private parseJsonObject(content: string): unknown {
    const trimmed = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    try {
      return JSON.parse(trimmed);
    } catch {
      const start = trimmed.indexOf('{');
      const end = trimmed.lastIndexOf('}');
      if (start < 0 || end <= start) throw new Error('Provider output does not contain a JSON object');
      return JSON.parse(trimmed.slice(start, end + 1));
    }
  }

  private numberConfig(value: string | undefined, fallback: number) {
    const parsed = Number(value ?? fallback);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }
}
