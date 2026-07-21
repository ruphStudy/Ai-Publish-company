import { Injectable, InternalServerErrorException, Logger, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { AiRequest, AiResponse } from './ai-provider.interface';
import { AiResponseParser } from './ai-response-parser';

@Injectable()
export class OpenAiClientService implements OnModuleInit {
  private readonly logger = new Logger(OpenAiClientService.name);

  constructor(private readonly parser: AiResponseParser) {}

  onModuleInit(): void {
    this.logger.log(
      `Resolved AI timeouts openaiRequestTimeoutMs=${this.numberConfig(process.env.OPENAI_REQUEST_TIMEOUT_MS, 1800000)} planningStageTimeoutMs=${this.numberConfig(process.env.BOOK_PLANNING_STAGE_TIMEOUT_MS, 900000)} writingStageTimeoutMs=${this.numberConfig(process.env.BOOK_WRITING_STAGE_TIMEOUT_MS, 2100000)} finalizationStageTimeoutMs=${this.numberConfig(process.env.BOOK_FINALIZATION_STAGE_TIMEOUT_MS, 2400000)}`,
    );
  }

  async generate(request: AiRequest): Promise<AiResponse> {
    if (!request.apiKey) throw new InternalServerErrorException('OPENAI_API_KEY is not configured');
    const controller = new AbortController();
    const startedAt = Date.now();
    const timeoutMs = Number.isFinite(request.timeoutMs) && request.timeoutMs > 0 ? request.timeoutMs : this.numberConfig(process.env.OPENAI_REQUEST_TIMEOUT_MS, 1800000);
    const stage = request.stage ?? 'UNKNOWN_STAGE';
    const attempt = request.attempt ?? 1;
    let providerTimedOut = false;
    const timeout = setTimeout(() => {
      providerTimedOut = true;
      controller.abort(new Error(`PROVIDER_TIMEOUT after ${timeoutMs}ms`));
    }, timeoutMs);

    try {
      this.logger.log(`OpenAI request starting stage=${stage} provider=openai model=${request.model} timeoutMs=${timeoutMs} attempt=${attempt} startedAt=${new Date(startedAt).toISOString()}`);
      const maxOutputTokens = this.numberConfig(process.env.BOOK_AI_MAX_OUTPUT_TOKENS, 0);
      const response = await fetch(`${request.baseUrl}/responses`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${request.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: request.model, input: request.prompt, ...(maxOutputTokens > 0 ? { max_output_tokens: maxOutputTokens } : {}) }),
        signal: controller.signal,
      });
      const payload = await response.json() as Record<string, unknown>;
      if (!response.ok) {
        const elapsedMs = Date.now() - startedAt;
        const providerError = this.parser.extractError(payload) ?? 'OpenAI request failed';
        const retryAfter = response.headers.get('retry-after') ?? 'none';
        const requestId = response.headers.get('x-request-id') ?? response.headers.get('openai-request-id') ?? 'none';
        const classification = response.status === 429
          ? providerError.toLowerCase().includes('quota') ? 'PROVIDER_QUOTA_EXCEEDED' : 'PROVIDER_RATE_LIMITED'
          : response.status === 401 || response.status === 403
            ? 'PROVIDER_AUTHENTICATION_FAILED'
            : response.status === 400 && providerError.toLowerCase().includes('model')
              ? 'PROVIDER_MODEL_INVALID'
              : 'PROVIDER_REQUEST_FAILED';
        this.logger.error(`OpenAI request failed classification=${classification} stage=${stage} provider=openai model=${request.model} status=${response.status} timeoutMs=${timeoutMs} elapsedMs=${elapsedMs} attempt=${attempt} retryAfter=${retryAfter} providerRequestId=${requestId} error=${providerError}`);
        throw new ServiceUnavailableException(
          `${classification} stage=${stage} provider=openai model=${request.model} status=${response.status} elapsedMs=${elapsedMs} retryAfter=${retryAfter} providerRequestId=${requestId}: ${providerError}`);
      }
      const content = this.parser.extractContent(payload);
      if (!content) {
        const elapsedMs = Date.now() - startedAt;
        this.logger.error(`OpenAI request failed classification=PROVIDER_RESPONSE_EMPTY stage=${stage} provider=openai model=${request.model} timeoutMs=${timeoutMs} elapsedMs=${elapsedMs} attempt=${attempt}`);
        throw new ServiceUnavailableException(`PROVIDER_RESPONSE_EMPTY stage=${stage} provider=openai model=${request.model} elapsedMs=${elapsedMs}`);
      }
      const usage = this.parser.extractUsage(payload);
      const estimatedCost = this.estimatedCost(request.model, usage);
      this.logger.log(`OpenAI request completed stage=${stage} operation=${request.operation ?? 'GENERATE'} provider=openai model=${request.model} bookId=${request.bookId ?? 'none'} generationRequestId=${request.generationRequestId ?? 'none'} chapterKey=${request.chapterKey ?? 'none'} attempt=${attempt} elapsedMs=${Date.now() - startedAt} responseReceived=true validation=content_present inputTokens=${usage.inputTokens} cachedInputTokens=${usage.cachedInputTokens} outputTokens=${usage.outputTokens} reasoningTokens=${usage.reasoningTokens} totalTokens=${usage.totalTokens} estimatedCost=${estimatedCost.totalEstimatedCost}`);
      return {
        provider: 'openai', model: request.model, content,
        requestId: typeof payload._request_id === 'string' ? payload._request_id : undefined,
        usage,
        estimatedCost,
      };
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      const elapsedMs = Date.now() - startedAt;
      const errorName = error instanceof Error ? error.name : 'UnknownError';
      const errorMessage = error instanceof Error ? error.message : 'OpenAI request failed';
      const cause = this.safeCause(error);
      const classified = providerTimedOut
        ? 'PROVIDER_TIMEOUT'
        : errorName === 'AbortError'
          ? 'NETWORK_ABORT'
          : errorMessage.toLowerCase().includes('fetch failed') || cause.code || cause.name
            ? 'PROVIDER_NETWORK_TRANSIENT'
          : errorMessage.includes('shutdown')
            ? 'APPLICATION_SHUTDOWN'
            : 'PROVIDER_REQUEST_FAILED';
      this.logger.error(`OpenAI request failed classification=${classified} stage=${stage} provider=openai model=${request.model} timeoutMs=${timeoutMs} elapsedMs=${elapsedMs} attempt=${attempt} errorClass=${error instanceof Error ? error.constructor.name : 'unknown'} errorName=${errorName} errorCode=${this.errorCode(error) ?? 'none'} causeName=${cause.name ?? 'none'} causeCode=${cause.code ?? 'none'} error=${errorMessage}`);
      throw new ServiceUnavailableException(
        `${classified} stage=${stage} provider=openai model=${request.model} timeoutMs=${timeoutMs} elapsedMs=${elapsedMs} attempt=${attempt} causeName=${cause.name ?? 'none'} causeCode=${cause.code ?? 'none'}: ${errorMessage}`);
    } finally {
      clearTimeout(timeout);
    }
  }

  private numberConfig(value: string | undefined, fallback: number) {
    const parsed = Number(value ?? fallback);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }

  private safeCause(error: unknown): { name?: string; code?: string } {
    if (!error || typeof error !== 'object' || !('cause' in error)) return {};
    const cause = (error as { cause?: unknown }).cause;
    if (!cause || typeof cause !== 'object') return {};
    const namedCause = cause as { name?: unknown; code?: unknown };
    return {
      name: typeof namedCause.name === 'string' ? namedCause.name : undefined,
      code: typeof namedCause.code === 'string' ? namedCause.code : undefined,
    };
  }

  private errorCode(error: unknown): string | null {
    if (!error || typeof error !== 'object' || !('code' in error)) return null;
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : null;
  }

  private estimatedCost(model: string, usage: AiResponse['usage']) {
    const key = model.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    const inputPerMillion = this.numberConfig(process.env[`OPENAI_PRICE_${key}_INPUT_PER_MILLION`], this.numberConfig(process.env.OPENAI_INPUT_COST_PER_MILLION_TOKENS, 0));
    const cachedInputPerMillion = this.numberConfig(process.env[`OPENAI_PRICE_${key}_CACHED_INPUT_PER_MILLION`], this.numberConfig(process.env.OPENAI_CACHED_INPUT_COST_PER_MILLION_TOKENS, inputPerMillion));
    const outputPerMillion = this.numberConfig(process.env[`OPENAI_PRICE_${key}_OUTPUT_PER_MILLION`], this.numberConfig(process.env.OPENAI_OUTPUT_COST_PER_MILLION_TOKENS, 0));
    const reasoningPerMillion = this.numberConfig(process.env[`OPENAI_PRICE_${key}_REASONING_PER_MILLION`], this.numberConfig(process.env.OPENAI_REASONING_COST_PER_MILLION_TOKENS, outputPerMillion));
    const billableInputTokens = Math.max(usage.inputTokens - usage.cachedInputTokens, 0);
    const inputCost = billableInputTokens * inputPerMillion / 1_000_000;
    const cachedInputCost = usage.cachedInputTokens * cachedInputPerMillion / 1_000_000;
    const outputCost = Math.max(usage.outputTokens - usage.reasoningTokens, 0) * outputPerMillion / 1_000_000;
    const reasoningCost = usage.reasoningTokens * reasoningPerMillion / 1_000_000;
    return {
      inputCost,
      cachedInputCost,
      outputCost,
      reasoningCost,
      totalEstimatedCost: inputCost + cachedInputCost + outputCost + reasoningCost,
      pricingVersion: process.env.OPENAI_PRICING_VERSION ?? 'env-configured-v1',
      currency: process.env.OPENAI_PRICING_CURRENCY ?? 'USD',
    };
  }
}
