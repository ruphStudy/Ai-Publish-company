import { BookProjectStatus } from './entities/book-project.entity';
import { GenerationRequestStage, GenerationRequestStatus } from './entities/generation-request.entity';

export interface GenerationRetryPolicyInput {
  bookStatus: BookProjectStatus | string;
  requestStatus: GenerationRequestStatus | string;
  failureClassification?: string | null;
  lastError?: string | null;
  currentStage?: GenerationRequestStage | string | null;
  failedStage?: string | null;
  activeExecutionId?: string | null;
  activeJobId?: string | null;
  retryExecutionCount?: number;
  executionTerminal?: boolean;
  maxRetryExecutions: number;
  hasDurableCheckpoint: boolean;
  hasCompletedPlanning: boolean;
  hasRecoverableChapterState: boolean;
  structuredRepairAttempts?: number;
  maxStructuredRepairAttempts?: number;
  isDeleted?: boolean;
}

export interface GenerationRetryDecision {
  retryable: boolean;
  retryReason: string;
  alreadyActive: boolean;
}

const CHECKPOINT_REQUIRED = new Set([
  'STRUCTURED_CHAPTER_VALIDATION_FAILED',
  'CHAPTER_STATE_TRANSITION_ERROR',
  'DATABASE_TRANSIENT_FAILURE',
  'DATABASE_PERSISTENCE_FAILED',
  'JOB_STALLED',
]);

const ALWAYS_RETRYABLE = new Set([
  'PROVIDER_TRANSIENT_FAILURE',
  'PROVIDER_RATE_LIMITED',
  'PROVIDER_TIMEOUT',
  'PROVIDER_NETWORK_TRANSIENT',
]);

const NEVER_RETRYABLE = new Set([
  'USER_CANCELLED',
  'VALIDATION_FAILED',
  'INVALID_USER_INPUT',
  'UNSUPPORTED_CONFIGURATION',
  'AUTHORIZATION_FAILURE',
  'PROVIDER_PERMANENT_FAILURE',
  'PROVIDER_AUTHENTICATION_FAILED',
  'PROVIDER_MODEL_INVALID',
  'PROVIDER_QUOTA_EXCEEDED',
  'STRUCTURED_REPAIR_LOOP_DETECTED',
  'CHAPTER_REVIEW_LOOP_DETECTED',
  'CHAPTER_REVIEW_RETRY_LIMIT_EXHAUSTED',
]);

export function inferFailureClassification(classification?: string | null, lastError?: string | null): string {
  if (classification) return classification.toUpperCase();
  const value = (lastError ?? '').toUpperCase();
  const known = [...CHECKPOINT_REQUIRED, ...ALWAYS_RETRYABLE, ...NEVER_RETRYABLE, 'MALFORMED_PROVIDER_RESPONSE', 'PROVIDER_REQUEST_FAILED'];
  return known.find((code) => value.includes(code)) ?? 'GENERATION_FAILED';
}

function transientProviderRequest(error?: string | null): boolean {
  return /(?:HTTP[_ ]?(?:429|5\d\d)|\b429\b|\b5\d\d\b|ECONNRESET|ETIMEDOUT|NETWORK|GATEWAY|HTML|CLOUDFLARE|TIMEOUT|ABORTED)/i.test(error ?? '');
}

export function evaluateGenerationRetry(input: GenerationRetryPolicyInput): GenerationRetryDecision {
  const alreadyActive = Boolean(input.activeExecutionId || input.activeJobId)
    || [GenerationRequestStatus.QUEUED, GenerationRequestStatus.RUNNING].includes(input.requestStatus as GenerationRequestStatus);
  if (alreadyActive) return { retryable: true, retryReason: 'Generation retry is already queued or running.', alreadyActive: true };
  if (input.isDeleted) return { retryable: false, retryReason: 'Deleted books cannot be retried.', alreadyActive: false };
  if (input.requestStatus === GenerationRequestStatus.CANCELLED || input.bookStatus === 'CANCELLED') {
    return { retryable: false, retryReason: 'Cancelled generation cannot be retried.', alreadyActive: false };
  }
  if ((input.retryExecutionCount ?? 0) >= input.maxRetryExecutions) {
    return { retryable: false, retryReason: 'The generation retry limit has been reached.', alreadyActive: false };
  }

  const classification = inferFailureClassification(input.failureClassification, input.lastError);
  if (NEVER_RETRYABLE.has(classification)) return { retryable: false, retryReason: 'This failure requires configuration or input changes before generation can continue.', alreadyActive: false };
  if (ALWAYS_RETRYABLE.has(classification)) return { retryable: true, retryReason: 'A temporary provider failure can be resumed safely.', alreadyActive: false };
  if (classification === 'PROVIDER_REQUEST_FAILED') {
    return transientProviderRequest(input.lastError)
      ? { retryable: true, retryReason: 'A temporary provider request failure can be resumed safely.', alreadyActive: false }
      : { retryable: false, retryReason: 'The provider rejected the request permanently.', alreadyActive: false };
  }
  if (classification === 'MALFORMED_PROVIDER_RESPONSE') {
    const repairAvailable = (input.structuredRepairAttempts ?? 0) < (input.maxStructuredRepairAttempts ?? 1);
    return input.hasDurableCheckpoint && repairAvailable
      ? { retryable: true, retryReason: 'The malformed provider response can be repaired from the saved checkpoint.', alreadyActive: false }
      : { retryable: false, retryReason: 'No safe provider-response repair remains.', alreadyActive: false };
  }
  if (CHECKPOINT_REQUIRED.has(classification)) {
    const checkpointValid = input.hasDurableCheckpoint || input.hasCompletedPlanning || input.hasRecoverableChapterState;
    return checkpointValid
      ? { retryable: true, retryReason: 'Generation can resume from the last completed step.', alreadyActive: false }
      : { retryable: false, retryReason: 'No valid recovery checkpoint is available.', alreadyActive: false };
  }
  return { retryable: false, retryReason: 'This generation failure is not safely retryable.', alreadyActive: false };
}

export function retryChapterTotal(input: { totalChapters?: number; completedChapters: number; isTestLimited?: boolean; maxChaptersLimit?: number | null }): number {
  if (input.isTestLimited) return Math.max(1, input.maxChaptersLimit ?? input.totalChapters ?? 1);
  return Math.max(input.totalChapters ?? 0, input.completedChapters);
}
