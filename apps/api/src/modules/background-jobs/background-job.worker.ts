import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Job } from 'bullmq';
import { isTransientMongoError, persistenceErrorMessage, withMongoPersistenceRetry } from '../../core/platform/mongodb-persistence-retry';
import { BACKGROUND_JOBS_QUEUE } from './background-job-dispatcher';
import { JobCheckpointService } from './background-job-checkpoint.service';
import { JobCancellationService } from './background-job-cancellation.service';
import { JobExecutionRepository } from './background-job.repository';
import { JobRegistry } from './background-job.registry';
import { JobExecutionStatus, JobFailureCategory } from './entities/background-job.entity';

@Injectable()
@Processor(BACKGROUND_JOBS_QUEUE, {
  concurrency: 10,
  lockDuration: Number(process.env.BOOK_GENERATION_JOB_LOCK_DURATION_MS ?? 2700000),
  lockRenewTime: Number(process.env.BOOK_GENERATION_JOB_LOCK_RENEW_TIME_MS ?? 30000),
  stalledInterval: Number(process.env.BOOK_GENERATION_JOB_STALLED_INTERVAL_MS ?? 60000),
  maxStalledCount: Number(process.env.BOOK_GENERATION_JOB_MAX_STALLED_COUNT ?? 2),
})
export class BackgroundJobWorker extends WorkerHost implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BackgroundJobWorker.name);
  private readonly workerId = `${process.pid}-${Date.now()}`;

  constructor(
    private readonly registry: JobRegistry,
    private readonly executions: JobExecutionRepository,
    private readonly checkpoints: JobCheckpointService,
    private readonly cancellation: JobCancellationService,
  ) { super(); }

  onModuleInit() {
    this.logger.log(`Background job worker resolved generation settings providerTimeoutMs=${Number(process.env.OPENAI_REQUEST_TIMEOUT_MS ?? 1800000)} writingTimeoutMs=${Number(process.env.BOOK_WRITING_STAGE_TIMEOUT_MS ?? 2100000)} finalizationTimeoutMs=${Number(process.env.BOOK_FINALIZATION_STAGE_TIMEOUT_MS ?? 2400000)} retryMaxAttempts=${Number(process.env.BOOK_AI_RETRY_MAX_ATTEMPTS ?? 5)} heartbeatIntervalMs=${Number(process.env.BOOK_GENERATION_HEARTBEAT_INTERVAL_MS ?? 30000)} staleHeartbeatMs=${Number(process.env.BOOK_GENERATION_STALE_HEARTBEAT_MS ?? 180000)} bullLockDurationMs=${Number(process.env.BOOK_GENERATION_JOB_LOCK_DURATION_MS ?? 2700000)} bullLockRenewTimeMs=${Number(process.env.BOOK_GENERATION_JOB_LOCK_RENEW_TIME_MS ?? 30000)} bullStalledIntervalMs=${Number(process.env.BOOK_GENERATION_JOB_STALLED_INTERVAL_MS ?? 60000)} bullMaxStalledCount=${Number(process.env.BOOK_GENERATION_JOB_MAX_STALLED_COUNT ?? 2)} models=${JSON.stringify({ default: process.env.OPENAI_MODEL_DEFAULT ?? process.env.OPENAI_WRITING_MODEL ?? 'gpt-5', research: process.env.OPENAI_MODEL_RESEARCH ?? null, knowledge: process.env.OPENAI_MODEL_KNOWLEDGE ?? null, strategy: process.env.OPENAI_MODEL_STRATEGY ?? null, blueprint: process.env.OPENAI_MODEL_BLUEPRINT ?? null, outline: process.env.OPENAI_MODEL_OUTLINE ?? null, chapterPlanning: process.env.OPENAI_MODEL_CHAPTER_PLANNING ?? null, chapterWriting: process.env.OPENAI_MODEL_CHAPTER_WRITING ?? null, chapterReview: process.env.OPENAI_MODEL_CHAPTER_REVIEW ?? null, finalization: process.env.OPENAI_MODEL_FINALIZATION ?? null, finalQuality: process.env.OPENAI_MODEL_FINAL_QUALITY ?? null })}`);
  }

  async process(job: Job<{ executionId: string }>) {
    const execution = await this.executions.findById(job.data.executionId);
    if (!execution) return;
    const definition = this.registry.find(execution.jobKey);
    const handler = definition ? this.registry.handler(definition.handlerKey) : null;
    if (!definition || !handler) {
      await this.executions.update(execution.executionId, { status: JobExecutionStatus.DEAD_LETTERED, deadLetter: true, failureCategory: JobFailureCategory.PERMANENT, errorCode: 'JOB_HANDLER_NOT_REGISTERED', errorMessage: 'Job handler is not registered', completedAt: new Date() });
      return;
    }
    await this.executions.update(execution.executionId, { status: JobExecutionStatus.RUNNING, startedAt: execution.startedAt ?? new Date(), workerId: this.workerId, attemptCount: execution.attemptCount + 1 });
    let timeout: ReturnType<typeof setTimeout> | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let heartbeatInFlight = false;
    let heartbeatPromise: Promise<unknown> | null = null;
    try {
      heartbeat = setInterval(() => {
        if (heartbeatInFlight) return;
        heartbeatInFlight = true;
        heartbeatPromise = withMongoPersistenceRetry(
          { operation: 'execution.heartbeat', executionId: execution.executionId },
          () => this.executions.update(execution.executionId, { progress: execution.progress }),
        ).catch((error) => this.logger.warn(JSON.stringify({ event: 'BACKGROUND_JOB_HEARTBEAT_FAILED', executionId: execution.executionId, classification: isTransientMongoError(error) ? 'DATABASE_TRANSIENT_FAILURE' : 'DATABASE_PERSISTENCE_FAILED', error: persistenceErrorMessage(error) })))
          .finally(() => { heartbeatInFlight = false; heartbeatPromise = null; });
      }, Number(process.env.BOOK_GENERATION_HEARTBEAT_INTERVAL_MS ?? 30000));
      const result = await Promise.race([
        handler.handle(execution.payload, { executionId: execution.executionId, tenantId: execution.tenantId, workspaceId: execution.workspaceId, projectId: execution.projectId, providerKey: execution.providerKey, marketplaceKey: execution.marketplaceKey, correlationId: execution.correlationId, checkpointData: execution.checkpoint ?? {}, cancellationRequested: () => this.cancellation.requested(execution.executionId), checkpoint: (checkpoint, progress) => this.checkpoints.update(execution.executionId, checkpoint, progress).then(() => undefined) }),
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('JOB_TIMEOUT')), definition.timeoutMs);
        }),
      ]);
      if (await this.cancellation.requested(execution.executionId)) return this.executions.update(execution.executionId, { status: JobExecutionStatus.CANCELLED, completedAt: new Date() });
      try {
        await withMongoPersistenceRetry(
          { operation: 'executions.update.success', executionId: execution.executionId },
          () => this.executions.update(execution.executionId, { status: JobExecutionStatus.SUCCEEDED, progress: 100, completedAt: new Date(), resultSummary: (result as Record<string, unknown>) ?? {} }),
        );
      } catch (error) {
        throw new Error(`DATABASE_PERSISTENCE_FAILED: unable to persist completed job result: ${persistenceErrorMessage(error)}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Job failed';
      if (message.toLowerCase().includes('lock')) this.logger.error(`JOB_LOCK_LOST executionId=${execution.executionId} jobKey=${execution.jobKey} error=${message}`);
      if (message.toLowerCase().includes('stalled')) this.logger.error(`JOB_STALLED executionId=${execution.executionId} jobKey=${execution.jobKey} error=${message}`);
      const timedOut = message === 'JOB_TIMEOUT';
      const code = timedOut ? 'JOB_TIMEOUT' : this.errorCode(error);
      const nonRetryable = ['PROVIDER_QUOTA_EXCEEDED', 'PROVIDER_AUTHENTICATION_FAILED', 'PROVIDER_MODEL_INVALID', 'PROVIDER_PERMANENT_FAILURE', 'PROVIDER_NOT_CONFIGURED', 'MALFORMED_PROVIDER_RESPONSE', 'CHAPTER_REVIEW_LOOP_DETECTED', 'CHAPTER_REVIEW_MALFORMED_RESPONSE', 'CHAPTER_QUALITY_THRESHOLD_NOT_MET', 'CHAPTER_REVIEW_RETRY_LIMIT_EXHAUSTED', 'VALIDATION_FAILED', 'USER_CANCELLED'].includes(code);
      const exhausted = nonRetryable || execution.attemptCount + 1 >= definition.retryPolicy.attempts;
      try {
        await withMongoPersistenceRetry(
          { operation: 'executions.update.failure', executionId: execution.executionId },
          () => this.executions.update(execution.executionId, { status: timedOut ? JobExecutionStatus.TIMED_OUT : exhausted ? JobExecutionStatus.DEAD_LETTERED : JobExecutionStatus.RETRYING, deadLetter: exhausted, failureCategory: this.failureCategory(error, timedOut), errorCode: timedOut ? 'JOB_TIMEOUT' : this.errorCode(error), errorMessage: message.slice(0, 500), completedAt: exhausted || timedOut ? new Date() : null }),
          {
            onRetry: (persistenceError, persistenceAttempt) => this.logger.warn(JSON.stringify({
              event: 'BACKGROUND_JOB_FAILURE_PERSISTENCE_RETRY',
              executionId: execution.executionId,
              originalError: persistenceErrorMessage(error),
              persistenceError: persistenceErrorMessage(persistenceError),
              persistenceAttempt,
              classification: 'DATABASE_TRANSIENT',
            })),
          },
        );
      } catch (persistenceError) {
        this.logger.error(JSON.stringify({
          level: 'CRITICAL',
          event: 'BACKGROUND_JOB_FAILURE_PERSISTENCE_UNAVAILABLE',
          executionId: execution.executionId,
          originalError: persistenceErrorMessage(error),
          persistenceError: persistenceErrorMessage(persistenceError),
          persistenceAttempt: 3,
          classification: isTransientMongoError(persistenceError) ? 'DATABASE_TRANSIENT' : 'DATABASE_PERSISTENCE_ERROR',
        }));
      }
      if (nonRetryable) return;
      throw error;
    } finally {
      if (timeout) clearTimeout(timeout);
      if (heartbeat) clearInterval(heartbeat);
      if (heartbeatPromise) await heartbeatPromise;
    }
  }

  private failureCategory(error: unknown, timedOut: boolean) {
    if (timedOut) return JobFailureCategory.TIMEOUT;
    if (isTransientMongoError(error)) return JobFailureCategory.TRANSIENT;
    const status = typeof error === 'object' && error && 'getStatus' in error && typeof (error as { getStatus?: unknown }).getStatus === 'function' ? Number((error as { getStatus: () => number }).getStatus()) : 0;
    if (status === 401) return JobFailureCategory.AUTHENTICATION;
    if (status === 403) return JobFailureCategory.AUTHORIZATION;
    if (status === 400 || status === 422) return JobFailureCategory.VALIDATION;
    if (status === 409) return JobFailureCategory.CONFLICT;
    if (status === 429) return JobFailureCategory.RATE_LIMITED;
    if (status >= 500) return JobFailureCategory.PROVIDER_UNAVAILABLE;
    const message = error instanceof Error ? error.message.toLowerCase() : '';
    if (message.includes('quota') || message.includes('authentication') || message.includes('model_invalid')) return JobFailureCategory.PERMANENT;
    if (message.includes('rate_limit') || message.includes('rate limit')) return JobFailureCategory.RATE_LIMITED;
    if (message.includes('abort') || message.includes('timeout') || message.includes('timed out')) return JobFailureCategory.TIMEOUT;
    if (message.includes('fetch failed') || message.includes('econnreset') || message.includes('etimedout') || message.includes('und_err')) return JobFailureCategory.PROVIDER_UNAVAILABLE;
    if (message.includes('openai') || message.includes('provider')) return JobFailureCategory.PROVIDER_UNAVAILABLE;
    return JobFailureCategory.UNKNOWN;
  }

  private errorCode(error: unknown) {
    if (isTransientMongoError(error)) return 'DATABASE_TRANSIENT';
    const message = error instanceof Error ? error.message.toUpperCase() : '';
    if (message.includes('WRITING_STAGE_TIMEOUT')) return 'WRITING_STAGE_TIMEOUT';
    if (message.includes('FINALIZATION_STAGE_TIMEOUT')) return 'FINALIZATION_STAGE_TIMEOUT';
    if (message.includes('STAGE_TIMEOUT')) return 'STAGE_TIMEOUT';
    if (message.includes('COULD NOT RENEW LOCK') || message.includes('MISSING LOCK') || message.includes('LOCK MISMATCH') || message.includes('LOCK')) return 'JOB_LOCK_LOST';
    if (message.includes('STALLED')) return 'JOB_STALLED';
    if (message.includes('QUOTA')) return 'PROVIDER_QUOTA_EXCEEDED';
    if (message.includes('RATE_LIMIT') || message.includes('RATE LIMIT') || message.includes('429')) return 'PROVIDER_RATE_LIMITED';
    if (message.includes('PROVIDER_TIMEOUT')) return 'PROVIDER_TIMEOUT';
    if (message.includes('NETWORK_ABORT')) return 'NETWORK_ABORT';
    if (message.includes('PROVIDER_NETWORK_TRANSIENT') || message.includes('FETCH FAILED') || message.includes('ECONNRESET') || message.includes('ETIMEDOUT') || message.includes('UND_ERR')) return 'PROVIDER_NETWORK_TRANSIENT';
    if (message.includes('USER_CANCELLED')) return 'USER_CANCELLED';
    if (message.includes('APPLICATION_SHUTDOWN')) return 'APPLICATION_SHUTDOWN';
    if (message.includes('PROVIDER_RESPONSE_EMPTY')) return 'PROVIDER_RESPONSE_EMPTY';
    if (message.includes('PROVIDER_GATEWAY_HTML')) return 'PROVIDER_TRANSIENT_FAILURE';
    if (message.includes('PROVIDER_HTTP_5')) return 'PROVIDER_TRANSIENT_FAILURE';
    if (message.includes('PROVIDER_PERMANENT_FAILURE')) return 'PROVIDER_PERMANENT_FAILURE';
    if (message.includes('MALFORMED_PROVIDER_RESPONSE')) return 'MALFORMED_PROVIDER_RESPONSE';
    if (message.includes('DATABASE_PERSISTENCE_FAILED')) return 'DATABASE_PERSISTENCE_FAILED';
    if (message.includes('CHAPTER_REVIEW_LOOP_DETECTED')) return 'CHAPTER_REVIEW_LOOP_DETECTED';
    if (message.includes('CHAPTER_REVIEW_MALFORMED_RESPONSE')) return 'CHAPTER_REVIEW_MALFORMED_RESPONSE';
    if (message.includes('CHAPTER_QUALITY_THRESHOLD_NOT_MET')) return 'CHAPTER_QUALITY_THRESHOLD_NOT_MET';
    if (message.includes('CHAPTER_REVIEW_RETRY_LIMIT_EXHAUSTED')) return 'CHAPTER_REVIEW_RETRY_LIMIT_EXHAUSTED';
    if (message.includes('PROVIDER_REQUEST_FAILED')) return 'PROVIDER_REQUEST_FAILED';
    if (message.includes('CONFIGURED')) return 'PROVIDER_NOT_CONFIGURED';
    if (message.includes('AUTHENTICATION')) return 'PROVIDER_AUTHENTICATION_FAILED';
    if (message.includes('MODEL_INVALID')) return 'PROVIDER_MODEL_INVALID';
    if (message.includes('ABORT')) return 'NETWORK_ABORT';
    if (message.includes('TIMEOUT')) return 'PROVIDER_TIMEOUT';
    if (message.includes('OPENAI') || message.includes('PROVIDER')) return 'PROVIDER_REQUEST_FAILED';
    if (message.includes('MALFORMED')) return 'PROVIDER_RESPONSE_INVALID';
    return 'JOB_FAILED';
  }

  async onModuleDestroy() {
    await this.worker?.close();
  }
}
