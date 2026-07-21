import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { OpenAiClientService } from '../../core/ai/openai-client.service';
import { aiWritingConfig } from '../ai-writing/config/ai-writing.config';

@Injectable()
export class BookPlanningAiProvider {
  constructor(private readonly openAi: OpenAiClientService) {}

  providerKey(): string {
    return 'openai';
  }

  model(stage?: string): string {
    const stageModelMap: Record<string, string | undefined> = {
      RESEARCH: process.env.OPENAI_MODEL_RESEARCH,
      KNOWLEDGE_SYNTHESIS: process.env.OPENAI_MODEL_KNOWLEDGE,
      BOOK_STRATEGY: process.env.OPENAI_MODEL_STRATEGY,
      BOOK_BLUEPRINT: process.env.OPENAI_MODEL_BLUEPRINT,
      OUTLINE: process.env.OPENAI_MODEL_OUTLINE,
      CHAPTER_PLANNING: process.env.OPENAI_MODEL_CHAPTER_PLANNING,
    };
    return (stage ? stageModelMap[stage] : undefined) || process.env.BOOK_PLANNING_OPENAI_MODEL || process.env.OPENAI_MODEL_DEFAULT || aiWritingConfig.openai.model;
  }

  parameters() {
    const timeoutMs = Math.max(
      this.numberConfig(process.env.BOOK_PLANNING_AI_TIMEOUT_MS, 1800000),
      this.numberConfig(process.env.OPENAI_REQUEST_TIMEOUT_MS, 1800000),
      1800000,
    );
    return {
      timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 1800000,
      structuredOutput: true,
    };
  }

  async generateJson(prompt: string, metadata?: { stage?: string; attempt?: number }): Promise<Record<string, unknown>> {
    const response = await this.openAi.generate({
      prompt,
      model: this.model(metadata?.stage),
      apiKey: aiWritingConfig.openai.apiKey,
      baseUrl: aiWritingConfig.openai.baseUrl,
      timeoutMs: this.parameters().timeoutMs,
      stage: metadata?.stage,
      attempt: metadata?.attempt,
    });

    try {
      const parsed = JSON.parse(response.content) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Provider output must be a JSON object');
      }
      return {
        ...(parsed as Record<string, unknown>),
        providerMetadata: {
          provider: response.provider,
          model: response.model,
          usage: response.usage,
          estimatedCost: response.estimatedCost,
          requestId: response.requestId,
        },
      };
    } catch (error) {
      throw new ServiceUnavailableException(
        error instanceof Error ? `Malformed planning provider output: ${error.message}` : 'Malformed planning provider output',
      );
    }
  }

  private numberConfig(value: string | undefined, fallback: number) {
    const parsed = Number(value ?? fallback);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }
}
