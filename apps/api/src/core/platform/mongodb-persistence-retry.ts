export interface MongoPersistenceRetryContext {
  operation: string;
  executionId?: string;
  generationRequestId?: string;
  stage?: string;
}

export interface MongoPersistenceRetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  jitterRatio?: number;
  random?: () => number;
  onRetry?: (error: unknown, attempt: number, context: MongoPersistenceRetryContext) => void;
}

const TRANSIENT_MONGODB_NAMES = new Set([
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoServerSelectionError',
  'MongoTopologyClosedError',
  'MongoNotConnectedError',
  'PoolClearedOnNetworkError',
]);

const NON_RETRYABLE_MONGODB_NAMES = new Set([
  'MongoServerError',
  'MongoBulkWriteError',
  'MongoWriteConcernError',
  'ValidationError',
  'ValidatorError',
  'CastError',
  'StrictModeError',
]);

export function isTransientMongoError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: unknown; message?: unknown; code?: unknown; cause?: unknown };
  const name = typeof candidate.name === 'string' ? candidate.name : '';
  const message = typeof candidate.message === 'string' ? candidate.message.toLowerCase() : '';
  const code = typeof candidate.code === 'string' ? candidate.code.toUpperCase() : candidate.code;

  if (NON_RETRYABLE_MONGODB_NAMES.has(name) || code === 11000 || code === 11001) return false;
  if (TRANSIENT_MONGODB_NAMES.has(name)) return true;
  if (code === 'ECONNRESET' || code === 'ETIMEDOUT') return true;
  if (
    message.includes('connection interrupted')
    || message.includes('server monitor timeout')
    || message.includes('connection pool cleared')
    || message.includes('poolclearedonnetworkerror')
    || message.includes('econnreset')
    || message.includes('etimedout')
  ) return true;
  return candidate.cause !== error && isTransientMongoError(candidate.cause);
}

export async function withMongoPersistenceRetry<T>(
  context: MongoPersistenceRetryContext,
  operation: () => Promise<T>,
  options: MongoPersistenceRetryOptions = {},
): Promise<T> {
  const maxAttempts = Math.min(Math.max(options.maxAttempts ?? 3, 1), 3);
  const baseDelayMs = Math.max(options.baseDelayMs ?? 250, 0);
  const jitterRatio = Math.min(Math.max(options.jitterRatio ?? 0.2, 0), 1);
  const random = options.random ?? Math.random;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isTransientMongoError(error) || attempt >= maxAttempts) throw error;
      options.onRetry?.(error, attempt, context);
      const retryDelays = [baseDelayMs, baseDelayMs * 3, baseDelayMs * 6];
      const exponentialDelay = retryDelays[attempt - 1] ?? retryDelays.at(-1) ?? baseDelayMs;
      const jitter = exponentialDelay * jitterRatio * ((random() * 2) - 1);
      await new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, Math.round(exponentialDelay + jitter))));
    }
  }

  throw new Error(`MongoDB persistence retry exhausted for ${context.operation}`);
}

export function persistenceErrorMessage(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
