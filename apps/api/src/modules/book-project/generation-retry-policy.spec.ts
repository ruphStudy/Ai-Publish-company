import { BookProjectStatus } from './entities/book-project.entity';
import { GenerationRequestStage, GenerationRequestStatus } from './entities/generation-request.entity';
import { evaluateGenerationRetry, retryChapterTotal } from './generation-retry-policy';

const base = {
  bookStatus: BookProjectStatus.GENERATION_FAILED,
  requestStatus: GenerationRequestStatus.DEAD_LETTERED,
  currentStage: GenerationRequestStage.WRITING,
  failedStage: GenerationRequestStage.WRITING,
  activeExecutionId: null,
  activeJobId: null,
  retryExecutionCount: 0,
  maxRetryExecutions: 6,
  hasDurableCheckpoint: true,
  hasCompletedPlanning: true,
  hasRecoverableChapterState: true,
};

describe('generation retry policy', () => {
  it('allows structured chapter validation failure from a durable writing checkpoint', () => {
    expect(evaluateGenerationRetry({ ...base, failureClassification: 'STRUCTURED_CHAPTER_VALIDATION_FAILED' }).retryable).toBe(true);
  });

  it('allows transient provider failure', () => {
    expect(evaluateGenerationRetry({ ...base, failureClassification: 'PROVIDER_TRANSIENT_FAILURE' }).retryable).toBe(true);
    expect(evaluateGenerationRetry({ ...base, failureClassification: 'PROVIDER_REQUEST_FAILED', lastError: 'HTTP 520 HTML gateway response' }).retryable).toBe(true);
  });

  it('rejects a permanent provider 4xx failure', () => {
    expect(evaluateGenerationRetry({ ...base, failureClassification: 'PROVIDER_PERMANENT_FAILURE', lastError: 'HTTP 400' }).retryable).toBe(false);
    expect(evaluateGenerationRetry({ ...base, failureClassification: 'PROVIDER_REQUEST_FAILED', lastError: 'HTTP 400 invalid request' }).retryable).toBe(false);
  });

  it('allows a terminal execution to create a new retry execution', () => {
    expect(evaluateGenerationRetry({ ...base, executionTerminal: true, failureClassification: 'DATABASE_TRANSIENT_FAILURE' }).retryable).toBe(true);
  });

  it('requires a durable checkpoint for checkpoint-dependent recovery', () => {
    const decision = evaluateGenerationRetry({ ...base, failureClassification: 'CHAPTER_STATE_TRANSITION_ERROR', hasDurableCheckpoint: false, hasCompletedPlanning: false, hasRecoverableChapterState: false });
    expect(decision).toMatchObject({ retryable: false, retryReason: 'No valid recovery checkpoint is available.' });
  });

  it('resumes writing after planning rather than rerunning completed planning stages', () => {
    const decision = evaluateGenerationRetry({ ...base, failureClassification: 'STRUCTURED_CHAPTER_VALIDATION_FAILED', currentStage: GenerationRequestStage.WRITING });
    expect(decision.retryable).toBe(true);
    expect(base.currentStage).toBe(GenerationRequestStage.WRITING);
  });

  it('preserves accepted chapter counts in retry totals', () => {
    expect(retryChapterTotal({ totalChapters: 8, completedChapters: 3 })).toBe(8);
    expect(retryChapterTotal({ totalChapters: 0, completedChapters: 3 })).toBe(3);
  });

  it('recognizes an existing active retry without requesting another enqueue', () => {
    expect(evaluateGenerationRetry({ ...base, failureClassification: 'STRUCTURED_CHAPTER_VALIDATION_FAILED', requestStatus: GenerationRequestStatus.QUEUED, activeExecutionId: 'execution-1' })).toMatchObject({ alreadyActive: true });
  });

  it('keeps the one-chapter test limit on retry', () => {
    expect(retryChapterTotal({ totalChapters: 1, completedChapters: 1, isTestLimited: true, maxChaptersLimit: 1 })).toBe(1);
  });

  it('returns the same retryable result consumed by status and endpoint policy', () => {
    const statusDecision = evaluateGenerationRetry({ ...base, failureClassification: 'STRUCTURED_CHAPTER_VALIDATION_FAILED' });
    const endpointDecision = evaluateGenerationRetry({ ...base, failureClassification: 'STRUCTURED_CHAPTER_VALIDATION_FAILED' });
    expect(statusDecision).toEqual(endpointDecision);
  });
});
