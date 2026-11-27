const numberConfig = (value: string | undefined, fallback: number) => {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const percentConfig = (value: string | undefined, fallback: number) => {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.min(parsed, 100) : fallback;
};

export const bookGenerationReliabilityConfig = {
  maxAttempts: numberConfig(process.env.BOOK_AI_RETRY_MAX_ATTEMPTS, 5),
  retryDelaysMs: [
    numberConfig(process.env.BOOK_AI_RETRY_DELAY_1_MS, 30000),
    numberConfig(process.env.BOOK_AI_RETRY_DELAY_2_MS, 120000),
    numberConfig(process.env.BOOK_AI_RETRY_DELAY_3_MS, 300000),
    numberConfig(process.env.BOOK_AI_RETRY_DELAY_4_MS, 900000),
    numberConfig(process.env.BOOK_AI_RETRY_DELAY_5_MS, 1800000),
  ],
  retryJitterPercent: percentConfig(process.env.BOOK_AI_RETRY_JITTER_PERCENT, 20),
  heartbeatIntervalMs: numberConfig(process.env.BOOK_GENERATION_HEARTBEAT_INTERVAL_MS, 30000),
  staleHeartbeatMs: numberConfig(process.env.BOOK_GENERATION_STALE_HEARTBEAT_MS, 180000),
  recoveryIntervalMs: numberConfig(process.env.BOOK_GENERATION_RECOVERY_INTERVAL_MS, 60000),
  recoveryLockMs: numberConfig(process.env.BOOK_GENERATION_RECOVERY_LOCK_MS, 120000),
  recoveryScanLimit: numberConfig(process.env.BOOK_GENERATION_RECOVERY_SCAN_LIMIT, 25),
  maxInputTokens: numberConfig(process.env.BOOK_AI_MAX_INPUT_TOKENS, 0),
  maxOutputTokens: numberConfig(process.env.BOOK_AI_MAX_OUTPUT_TOKENS, 0),
  maxContextCharacters: numberConfig(process.env.BOOK_AI_MAX_CONTEXT_CHARACTERS, 60000),
};

export function nextGenerationRetryAt(attempt: number, now = new Date()): Date {
  const index = Math.max(Math.min(attempt - 1, bookGenerationReliabilityConfig.retryDelaysMs.length - 1), 0);
  const baseDelay = bookGenerationReliabilityConfig.retryDelaysMs[index];
  const jitterRange = baseDelay * (bookGenerationReliabilityConfig.retryJitterPercent / 100);
  const jitter = jitterRange ? Math.round((Math.random() * jitterRange * 2) - jitterRange) : 0;
  return new Date(now.getTime() + Math.max(baseDelay + jitter, 1000));
}

export function classifyBookGenerationError(error: unknown): { code: string; retryable: boolean; generationRetryable: boolean; summary: string } {
  const message = error instanceof Error ? error.message : String(error ?? 'Generation failed');
  const upper = message.toUpperCase();
  for (const code of ['STRUCTURED_CHAPTER_VALIDATION_FAILED', 'STRUCTURED_REPAIR_LOOP_DETECTED', 'CHAPTER_STATE_TRANSITION_ERROR', 'CHAPTER_REVIEW_LOOP_DETECTED', 'CHAPTER_REVIEW_MALFORMED_RESPONSE', 'CHAPTER_QUALITY_THRESHOLD_NOT_MET', 'CHAPTER_REVIEW_RETRY_LIMIT_EXHAUSTED']) {
    if (upper.includes(code)) return { code, retryable: false, generationRetryable: ['STRUCTURED_CHAPTER_VALIDATION_FAILED', 'CHAPTER_STATE_TRANSITION_ERROR'].includes(code), summary: message.slice(0, 500) };
  }
  if (upper.includes('DATABASE_PERSISTENCE_FAILED')) return { code: 'DATABASE_PERSISTENCE_FAILED', retryable: true, generationRetryable: true, summary: message.slice(0, 500) };
  if (upper.includes('MONGONETWORK') || upper.includes('POOLCLEARED') || upper.includes('SERVER SELECTION') || upper.includes('ECONNRESET') || upper.includes('ETIMEDOUT')) return { code: 'DATABASE_TRANSIENT_FAILURE', retryable: true, generationRetryable: true, summary: message.slice(0, 500) };
  if (upper.includes('MALFORMED_PROVIDER_RESPONSE')) return { code: 'MALFORMED_PROVIDER_RESPONSE', retryable: false, generationRetryable: true, summary: message.slice(0, 500) };
  if (upper.includes('PROVIDER_PERMANENT_FAILURE')) return { code: 'PROVIDER_PERMANENT_FAILURE', retryable: false, generationRetryable: false, summary: message.slice(0, 500) };
  if (upper.includes('PROVIDER_GATEWAY_HTML') || upper.includes('PROVIDER_HTTP_5')) return { code: 'PROVIDER_TRANSIENT_FAILURE', retryable: true, generationRetryable: true, summary: message.slice(0, 500) };
  if (upper.includes('PROVIDER_QUOTA_EXCEEDED') || upper.includes('PROVIDER_AUTHENTICATION_FAILED') || upper.includes('PROVIDER_MODEL_INVALID') || upper.includes('VALIDATION_FAILED')) {
    return { code: upper.includes('QUOTA') ? 'PROVIDER_QUOTA_EXCEEDED' : upper.includes('AUTHENTICATION') ? 'PROVIDER_AUTHENTICATION_FAILED' : upper.includes('MODEL') ? 'PROVIDER_MODEL_INVALID' : 'VALIDATION_FAILED', retryable: false, generationRetryable: false, summary: message.slice(0, 500) };
  }
  if (upper.includes('RATE_LIMIT') || upper.includes('429')) return { code: 'PROVIDER_RATE_LIMITED', retryable: true, generationRetryable: true, summary: message.slice(0, 500) };
  if (upper.includes('PROVIDER_TIMEOUT') || upper.includes('STAGE_TIMEOUT') || upper.includes('JOB_TIMEOUT') || upper.includes('TIMED OUT')) return { code: 'PROVIDER_TIMEOUT', retryable: true, generationRetryable: true, summary: message.slice(0, 500) };
  if (upper.includes('FETCH FAILED') || upper.includes('ECONNRESET') || upper.includes('ETIMEDOUT') || upper.includes('UND_ERR') || upper.includes('NETWORK_ABORT')) return { code: 'PROVIDER_NETWORK_TRANSIENT', retryable: true, generationRetryable: true, summary: message.slice(0, 500) };
  if (upper.includes('USER_CANCELLED') || upper.includes('CANCELLED')) return { code: 'USER_CANCELLED', retryable: false, generationRetryable: false, summary: message.slice(0, 500) };
  return { code: 'PROVIDER_REQUEST_FAILED', retryable: true, generationRetryable: true, summary: message.slice(0, 500) };
}
