import { Injectable, InternalServerErrorException, Logger, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { AiRequest, AiResponse } from './ai-provider.interface';
import { AiResponseParser } from './ai-response-parser';

class OpenAiRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean,
    readonly retryAfterMs: number | null,
    readonly providerRequestId: string | null,
  ) {
    super(message);
    this.name = 'OpenAiRequestError';
  }
}

interface ProviderRequestDiagnostic {
  stage: string;
  model: string;
  endpoint: string;
  payloadBytes: number;
  promptTokenEstimate: number;
  completionTokenEstimate: number;
  totalContextTokenEstimate: number;
  maxOutputTokens: number | null;
  responseFormat: string;
  timeoutMs: number;
  streaming: boolean;
  options: string[];
}

@Injectable()
export class OpenAiClientService implements OnModuleInit {
  private readonly logger = new Logger(OpenAiClientService.name);
  private readonly requestDiagnostics = new Map<string, Map<string, ProviderRequestDiagnostic>>();

  constructor(private readonly parser: AiResponseParser) {}

  onModuleInit(): void {
    this.logger.log(`Resolved AI timeouts openaiRequestTimeoutMs=${this.numberConfig(process.env.OPENAI_REQUEST_TIMEOUT_MS, 1800000)} planningStageTimeoutMs=${this.numberConfig(process.env.BOOK_PLANNING_STAGE_TIMEOUT_MS, 900000)} writingStageTimeoutMs=${this.numberConfig(process.env.BOOK_WRITING_STAGE_TIMEOUT_MS, 2100000)} finalizationStageTimeoutMs=${this.numberConfig(process.env.BOOK_FINALIZATION_STAGE_TIMEOUT_MS, 2400000)}`);
  }

  async generate(request: AiRequest): Promise<AiResponse> {
    if (!request.apiKey) throw new InternalServerErrorException('OPENAI_API_KEY is not configured');
    const maxAttempts = Math.min(this.numberConfig(process.env.OPENAI_HTTP_MAX_ATTEMPTS, 3), 5);
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await this.requestOnce(request, attempt);
      } catch (error) {
        lastError = error;
        const classified = error instanceof OpenAiRequestError ? error : this.classifyNetworkError(error);
        if (!classified.retryable || attempt >= maxAttempts) {
          throw new ServiceUnavailableException(`${classified.code} provider=openai model=${request.model} attempt=${attempt} providerRequestId=${classified.providerRequestId ?? 'none'}: ${classified.message}`);
        }
        const delayMs = classified.retryAfterMs ?? this.retryDelay(attempt);
        this.logger.warn(`OpenAI request retrying classification=${classified.code} stage=${request.stage ?? 'UNKNOWN_STAGE'} model=${request.model} attempt=${attempt} nextAttempt=${attempt + 1} delayMs=${delayMs} providerRequestId=${classified.providerRequestId ?? 'none'}`);
        await this.delay(delayMs);
      }
    }
    throw lastError;
  }

  private async requestOnce(request: AiRequest, attempt: number): Promise<AiResponse> {
    const controller = new AbortController();
    const startedAt = Date.now();
    const timeoutMs = Number.isFinite(request.timeoutMs) && request.timeoutMs > 0 ? request.timeoutMs : this.numberConfig(process.env.OPENAI_REQUEST_TIMEOUT_MS, 1800000);
    const stage = request.stage ?? 'UNKNOWN_STAGE';
    const endpoint = `${request.baseUrl.replace(/\/$/, '')}/responses`;
    const maxOutputTokens = this.numberConfig(process.env.BOOK_AI_MAX_OUTPUT_TOKENS, 0);
    const requestPayload = { model: request.model, input: request.prompt, ...(maxOutputTokens > 0 ? { max_output_tokens: maxOutputTokens } : {}) };
    const serializedPayload = JSON.stringify(requestPayload);
    const diagnostic = this.buildDiagnostic(stage, request.model, this.safeRequestUrl(endpoint), serializedPayload, request.prompt, maxOutputTokens, timeoutMs);
    this.rememberDiagnostic(request.generationRequestId, diagnostic);
    let providerTimedOut = false;
    const timeout = setTimeout(() => {
      providerTimedOut = true;
      controller.abort(new Error(`PROVIDER_TIMEOUT after ${timeoutMs}ms`));
    }, timeoutMs);
    try {
      this.logger.log(JSON.stringify({ event: 'OPENAI_REQUEST_DIAGNOSTIC', provider: 'openai', requestType: 'responses', requestUrl: diagnostic.endpoint, retryCount: Math.max(attempt - 1, 0), attempt, startedAt: new Date(startedAt).toISOString(), ...diagnostic, ...this.promptShapeDiagnostic(request.prompt, diagnostic) }));
      this.logBackMatterComparison(request.generationRequestId, diagnostic);
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${request.apiKey}`, 'Content-Type': 'application/json' },
        body: serializedPayload,
        signal: controller.signal,
      });
      const providerRequestId = response.headers.get('x-request-id') ?? response.headers.get('openai-request-id');
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      const body = await response.text();
      const preview = this.sanitizedPreview(body);
      const retryAfterMs = this.retryAfterMs(response.headers.get('retry-after'));
      const isJson = contentType.includes('application/json') || contentType.includes('+json');
      let payload: Record<string, unknown> | null = null;
      if (isJson || this.looksLikeJson(body)) {
        try {
          const parsed = JSON.parse(body) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) payload = parsed as Record<string, unknown>;
        } catch {
          if (response.ok) throw new OpenAiRequestError('MALFORMED_PROVIDER_RESPONSE', `OpenAI returned malformed JSON status=${response.status} contentType=${contentType || 'unknown'} preview=${preview}`, false, null, providerRequestId);
        }
      }
      if (!response.ok) {
        this.logger.error(JSON.stringify({ event: 'OPENAI_HTTP_FAILURE_DIAGNOSTIC', stage, provider: 'openai', model: request.model, requestUrl: diagnostic.endpoint, requestType: 'responses', attempt, retryCount: Math.max(attempt - 1, 0), elapsedMs: Date.now() - startedAt, httpStatus: response.status, responseHeaders: this.safeResponseHeaders(response.headers), cfRay: response.headers.get('cf-ray'), server: response.headers.get('server'), providerRequestId, retryAfter: response.headers.get('retry-after'), contentType: contentType || null, bodyPreview: preview }));
        const providerError = payload ? this.parser.extractError(payload) : null;
        const classification = this.httpClassification(response.status, contentType, body, providerError);
        throw new OpenAiRequestError(classification.code, `status=${response.status} contentType=${contentType || 'unknown'} preview=${preview}`, classification.retryable, retryAfterMs, providerRequestId);
      }
      if (!payload) {
        const gatewayHtml = this.isHtml(contentType, body);
        throw new OpenAiRequestError(gatewayHtml ? 'PROVIDER_GATEWAY_HTML' : 'MALFORMED_PROVIDER_RESPONSE', `OpenAI returned non-JSON content status=${response.status} contentType=${contentType || 'unknown'} preview=${preview}`, gatewayHtml, retryAfterMs, providerRequestId);
      }
      const content = this.parser.extractContent(payload);
      if (!content) throw new OpenAiRequestError('PROVIDER_RESPONSE_EMPTY', 'OpenAI response did not contain generated content', true, retryAfterMs, providerRequestId);
      const usage = this.parser.extractUsage(payload);
      const estimatedCost = this.estimatedCost(request.model, usage);
      this.logger.log(`OpenAI request completed stage=${stage} operation=${request.operation ?? 'GENERATE'} provider=openai model=${request.model} bookId=${request.bookId ?? 'none'} generationRequestId=${request.generationRequestId ?? 'none'} chapterKey=${request.chapterKey ?? 'none'} attempt=${attempt} elapsedMs=${Date.now() - startedAt} responseReceived=true validation=content_present providerRequestId=${providerRequestId ?? 'none'} totalTokens=${usage.totalTokens}`);
      return { provider: 'openai', model: request.model, content, requestId: providerRequestId ?? (typeof payload._request_id === 'string' ? payload._request_id : undefined), usage, estimatedCost };
    } catch (error) {
      if (error instanceof OpenAiRequestError) throw error;
      if (providerTimedOut) throw new OpenAiRequestError('PROVIDER_TIMEOUT', `request timed out after ${timeoutMs}ms`, true, null, null);
      throw this.classifyNetworkError(error);
    } finally {
      clearTimeout(timeout);
    }
  }

  private httpClassification(status: number, contentType: string, body: string, providerError: string | null) {
    const error = (providerError ?? '').toLowerCase();
    if (status === 429) return { code: error.includes('quota') ? 'PROVIDER_QUOTA_EXCEEDED' : 'PROVIDER_RATE_LIMITED', retryable: !error.includes('quota') };
    if ([500, 502, 503, 504].includes(status)) return { code: this.isHtml(contentType, body) ? 'PROVIDER_GATEWAY_HTML' : `PROVIDER_HTTP_${status}`, retryable: true };
    if (status === 401 || status === 403) return { code: 'PROVIDER_AUTHENTICATION_FAILED', retryable: false };
    if (status === 400 && error.includes('model')) return { code: 'PROVIDER_MODEL_INVALID', retryable: false };
    if (status >= 400 && status < 500) return { code: 'PROVIDER_PERMANENT_FAILURE', retryable: false };
    return { code: 'PROVIDER_REQUEST_FAILED', retryable: false };
  }

  private classifyNetworkError(error: unknown) {
    const message = error instanceof Error ? error.message : 'OpenAI request failed';
    const name = error instanceof Error ? error.name : 'UnknownError';
    const cause = this.safeCause(error);
    const code = cause.code ?? this.errorCode(error);
    const reset = code === 'ECONNRESET' || code === 'ETIMEDOUT' || /fetch failed|socket|connection reset/i.test(message);
    return new OpenAiRequestError(name === 'AbortError' ? 'NETWORK_ABORT' : reset ? 'PROVIDER_NETWORK_TRANSIENT' : 'PROVIDER_REQUEST_FAILED', message, name === 'AbortError' || reset, null, null);
  }

  private retryAfterMs(value: string | null) {
    if (!value) return null;
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 300000);
    const date = Date.parse(value);
    return Number.isFinite(date) ? Math.min(Math.max(date - Date.now(), 0), 300000) : null;
  }

  private retryDelay(attempt: number) {
    const base = this.numberConfig(process.env.OPENAI_HTTP_RETRY_BASE_DELAY_MS, 1000);
    const maximum = this.numberConfig(process.env.OPENAI_HTTP_RETRY_MAX_DELAY_MS, 30000);
    const exponential = Math.min(base * (2 ** Math.max(attempt - 1, 0)), maximum);
    return Math.round(exponential * (0.8 + Math.random() * 0.4));
  }

  private sanitizedPreview(body: string) {
    return body.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').replace(/(bearer|api[_ -]?key)\s*[:=]?\s*[^\s,;]+/gi, '$1=[redacted]').slice(0, 300);
  }

  private buildDiagnostic(stage: string, model: string, endpoint: string, payload: string, prompt: string, maxOutputTokens: number, timeoutMs: number): ProviderRequestDiagnostic {
    const promptTokenEstimate = this.estimateTokens(prompt);
    const completionTokenEstimate = maxOutputTokens > 0 ? maxOutputTokens : this.numberConfig(process.env.OPENAI_ESTIMATED_COMPLETION_TOKENS, 4096);
    return { stage, model, endpoint, payloadBytes: Buffer.byteLength(payload, 'utf8'), promptTokenEstimate, completionTokenEstimate, totalContextTokenEstimate: promptTokenEstimate + completionTokenEstimate, maxOutputTokens: maxOutputTokens > 0 ? maxOutputTokens : null, responseFormat: 'none', timeoutMs, streaming: false, options: maxOutputTokens > 0 ? ['model', 'input', 'max_output_tokens'] : ['model', 'input'] };
  }

  private promptShapeDiagnostic(prompt: string, diagnostic: ProviderRequestDiagnostic) {
    const contextLimit = this.optionalPositiveNumber(process.env.OPENAI_CONTEXT_WINDOW_TOKENS);
    const payloadLimit = this.optionalPositiveNumber(process.env.OPENAI_MAX_REQUEST_PAYLOAD_BYTES);
    const paragraphs = prompt.split(/\n\s*\n/).map((value) => value.trim()).filter((value) => value.length >= 200);
    const seen = new Set<string>();
    let duplicateSegmentCount = 0;
    let duplicateSegmentBytes = 0;
    for (const paragraph of paragraphs) {
      const normalized = paragraph.replace(/\s+/g, ' ').toLowerCase();
      if (seen.has(normalized)) {
        duplicateSegmentCount += 1;
        duplicateSegmentBytes += Buffer.byteLength(paragraph, 'utf8');
      } else seen.add(normalized);
    }
    return {
      configuredContextWindowTokens: contextLimit,
      contextWindowExceeded: contextLimit === null ? null : diagnostic.totalContextTokenEstimate > contextLimit,
      configuredPayloadLimitBytes: payloadLimit,
      payloadLimitExceeded: payloadLimit === null ? null : diagnostic.payloadBytes > payloadLimit,
      duplicateSegmentCount,
      duplicateSegmentBytes,
      chapterMarkerCount: (prompt.match(/chapter(?:Key|Number|Title|\s+\d+)/gi) ?? []).length,
      findingsMarkerCount: (prompt.match(/findings?/gi) ?? []).length,
      revisionsMarkerCount: (prompt.match(/revisions?/gi) ?? []).length,
      fullBookPossiblyEmbedded: (prompt.match(/"(?:body|contentBlocks|markdown)"\s*:/gi) ?? []).length > 2,
      tokenEstimateMethod: 'utf8_chars_div_4',
    };
  }

  private rememberDiagnostic(generationRequestId: string | undefined, diagnostic: ProviderRequestDiagnostic) {
    if (!generationRequestId) return;
    const stageKey = diagnostic.stage.startsWith('WRITING:') || diagnostic.stage === 'WRITING' ? 'CHAPTER_GENERATION' : diagnostic.stage;
    const stages = this.requestDiagnostics.get(generationRequestId) ?? new Map<string, ProviderRequestDiagnostic>();
    stages.set(stageKey, diagnostic);
    this.requestDiagnostics.set(generationRequestId, stages);
    if (this.requestDiagnostics.size > 100) this.requestDiagnostics.delete(this.requestDiagnostics.keys().next().value as string);
  }

  private logBackMatterComparison(generationRequestId: string | undefined, diagnostic: ProviderRequestDiagnostic) {
    if (!generationRequestId || diagnostic.stage !== 'BACK_MATTER_GENERATION') return;
    const stages = this.requestDiagnostics.get(generationRequestId);
    const comparison = ['CHAPTER_GENERATION', 'FRONT_MATTER_GENERATION', 'BACK_MATTER_GENERATION'].map((stage) => {
      const item = stages?.get(stage);
      return item ? { stage, ...item, payloadDeltaFromBackMatter: item.payloadBytes - diagnostic.payloadBytes, tokenDeltaFromBackMatter: item.totalContextTokenEstimate - diagnostic.totalContextTokenEstimate } : { stage, unavailable: true };
    });
    this.logger.warn(JSON.stringify({ event: 'BACK_MATTER_PROVIDER_REQUEST_COMPARISON', generationRequestId, comparison }));
  }

  private safeResponseHeaders(headers: Headers) {
    const output: Record<string, string> = {};
    if (typeof headers.forEach === 'function') headers.forEach((value, key) => { output[key.toLowerCase()] = /set-cookie|authorization|api-key/i.test(key) ? '[redacted]' : value.slice(0, 500); });
    else for (const key of ['content-type', 'cf-ray', 'server', 'x-request-id', 'openai-request-id', 'retry-after']) { const value = headers.get(key); if (value) output[key] = value.slice(0, 500); }
    return output;
  }

  private safeRequestUrl(value: string) {
    try { const url = new URL(value); url.username = ''; url.password = ''; url.search = ''; url.hash = ''; return url.toString(); }
    catch { return value.split('?')[0]; }
  }

  private estimateTokens(value: string) { return Math.ceil(value.length / 4); }
  private optionalPositiveNumber(value: string | undefined) { const parsed = Number(value); return value && Number.isFinite(parsed) && parsed > 0 ? parsed : null; }

  private looksLikeJson(body: string) { return /^[\s\uFEFF]*[\[{]/.test(body); }
  private isHtml(contentType: string, body: string) { return contentType.includes('text/html') || /^\s*<!doctype\s+html|^\s*<html/i.test(body); }
  private delay(ms: number) { return new Promise<void>((resolve) => setTimeout(resolve, ms)); }
  private numberConfig(value: string | undefined, fallback: number) { const parsed = Number(value ?? fallback); return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback; }
  private safeCause(error: unknown): { name?: string; code?: string } { if (!error || typeof error !== 'object' || !('cause' in error)) return {}; const cause = (error as { cause?: unknown }).cause; if (!cause || typeof cause !== 'object') return {}; const candidate = cause as { name?: unknown; code?: unknown }; return { name: typeof candidate.name === 'string' ? candidate.name : undefined, code: typeof candidate.code === 'string' ? candidate.code : undefined }; }
  private errorCode(error: unknown) { if (!error || typeof error !== 'object' || !('code' in error)) return null; const code = (error as { code?: unknown }).code; return typeof code === 'string' ? code : null; }
  private estimatedCost(model: string, usage: AiResponse['usage']) {
    const key = model.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    const inputPerMillion = this.numberConfig(process.env[`OPENAI_PRICE_${key}_INPUT_PER_MILLION`], this.numberConfig(process.env.OPENAI_INPUT_COST_PER_MILLION_TOKENS, 0));
    const cachedInputPerMillion = this.numberConfig(process.env[`OPENAI_PRICE_${key}_CACHED_INPUT_PER_MILLION`], this.numberConfig(process.env.OPENAI_CACHED_INPUT_COST_PER_MILLION_TOKENS, inputPerMillion));
    const outputPerMillion = this.numberConfig(process.env[`OPENAI_PRICE_${key}_OUTPUT_PER_MILLION`], this.numberConfig(process.env.OPENAI_OUTPUT_COST_PER_MILLION_TOKENS, 0));
    const reasoningPerMillion = this.numberConfig(process.env[`OPENAI_PRICE_${key}_REASONING_PER_MILLION`], this.numberConfig(process.env.OPENAI_REASONING_COST_PER_MILLION_TOKENS, outputPerMillion));
    const inputCost = Math.max(usage.inputTokens - usage.cachedInputTokens, 0) * inputPerMillion / 1_000_000;
    const cachedInputCost = usage.cachedInputTokens * cachedInputPerMillion / 1_000_000;
    const outputCost = Math.max(usage.outputTokens - usage.reasoningTokens, 0) * outputPerMillion / 1_000_000;
    const reasoningCost = usage.reasoningTokens * reasoningPerMillion / 1_000_000;
    return { inputCost, cachedInputCost, outputCost, reasoningCost, totalEstimatedCost: inputCost + cachedInputCost + outputCost + reasoningCost, pricingVersion: process.env.OPENAI_PRICING_VERSION ?? 'env-configured-v1', currency: process.env.OPENAI_PRICING_CURRENCY ?? 'USD' };
  }
}
