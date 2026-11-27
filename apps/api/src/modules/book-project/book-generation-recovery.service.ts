import { randomUUID } from 'node:crypto';
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { BackgroundJobService } from '../background-jobs/background-job.service';
import { bookGenerationReliabilityConfig } from './config/book-generation-reliability.config';
import { BookGenerationStage, BookGenerationStageStatus, ChapterGenerationStatus, ChapterReviewStatus, GeneratedChapter } from './entities/book-generation-artifacts.entity';
import { BookProject, BookProjectStatus } from './entities/book-project.entity';
import { GenerationRequest, GenerationRequestStage, GenerationRequestStatus } from './entities/generation-request.entity';

interface QueueState { exists: boolean; executionId: string | null; jobId: string | null; state: string }

@Injectable()
export class BookGenerationRecoveryService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(BookGenerationRecoveryService.name);
  private readonly scannerId = `${process.pid}-${randomUUID()}`;
  private timer: ReturnType<typeof setInterval> | null = null;
  private recovering = false;

  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(GenerationRequest.name) private readonly requests: Model<GenerationRequest>,
    @InjectModel(BookProject.name) private readonly books: Model<BookProject>,
    @InjectModel(BookGenerationStage.name) private readonly stages: Model<BookGenerationStage>,
    @InjectModel(GeneratedChapter.name) private readonly chapters: Model<GeneratedChapter>,
    private readonly backgroundJobs: BackgroundJobService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.waitUntilReady();
      await this.runRecoveryScan('STARTUP');
    } catch (error) {
      this.log('GENERATION_RECOVERY_FAILED', { recoveryAction: 'STARTUP_READINESS', error: this.message(error) });
    } finally {
      this.timer = setInterval(() => { void this.runRecoveryScan('PERIODIC'); }, bookGenerationReliabilityConfig.recoveryIntervalMs);
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runRecoveryScan(trigger = 'MANUAL'): Promise<void> {
    if (this.recovering) return;
    this.recovering = true;
    const scanLockId = `${this.scannerId}:${randomUUID()}`;
    try {
      await this.waitUntilReady();
      if (!(await this.acquireScanLock(scanLockId))) {
        this.log('GENERATION_RECOVERY_SKIPPED', { recoveryAction: 'SCAN_LOCK_HELD', trigger });
        return;
      }
      const staleBefore = new Date(Date.now() - bookGenerationReliabilityConfig.staleHeartbeatMs);
      const candidates = await this.requests.find({
        status: { $in: [GenerationRequestStatus.PENDING, GenerationRequestStatus.QUEUED, GenerationRequestStatus.RUNNING, GenerationRequestStatus.RETRY_PENDING] },
        isDeleted: { $ne: true },
        $and: [
          { $or: [{ heartbeatAt: null }, { heartbeatAt: { $lt: staleBefore } }] },
          { $or: [{ lastActivityAt: null }, { lastActivityAt: { $lt: staleBefore } }] },
          { updatedAt: { $lt: staleBefore } },
        ],
      }).sort({ updatedAt: 1 }).limit(bookGenerationReliabilityConfig.recoveryScanLimit).exec();
      this.log('GENERATION_RECOVERY_SCAN', { trigger, candidateCount: candidates.length, staleBefore, recoveryAction: 'CORRELATE_QUEUE' });
      for (const request of candidates) await this.inspectCandidate(request);
    } catch (error) {
      this.log('GENERATION_RECOVERY_FAILED', { trigger, recoveryAction: 'SCAN', error: this.message(error) });
    } finally {
      await this.releaseScanLock(scanLockId).catch((error) => this.log('GENERATION_RECOVERY_FAILED', { recoveryAction: 'SCAN_LOCK_RELEASE', error: this.message(error) }));
      this.recovering = false;
    }
  }

  private async inspectCandidate(request: GenerationRequest): Promise<void> {
    const generationRequestId = String(request._id);
    const queueState = await this.backgroundJobs.generationJobState(generationRequestId, [request.activeJobId, request.activeExecutionId]);
    if (queueState.exists) {
      await this.reconcileExistingJob(request, queueState);
      return;
    }

    const checkpoint = await this.durableCheckpoint(request);
    this.log('GENERATION_ZOMBIE_DETECTED', this.context(request, queueState, checkpoint, 'RECOVER_OR_FAIL'));
    if (!checkpoint.safe) {
      await this.markUnrecoverable(request, checkpoint.reason);
      return;
    }

    const lockId = `${this.scannerId}:${randomUUID()}`;
    const lockExpiresAt = new Date(Date.now() + bookGenerationReliabilityConfig.recoveryLockMs);
    const lock = await this.requests.updateOne(
      {
        _id: request._id as Types.ObjectId,
        status: request.status,
        $or: [{ recoveryLockExpiresAt: null }, { recoveryLockExpiresAt: { $lt: new Date() } }, { recoveryLockId: this.scannerId }],
      },
      { $set: { recoveryState: 'RECOVERING', recoveryLockId: lockId, recoveryLockExpiresAt: lockExpiresAt, lastActivityAt: new Date(), lastDurableCheckpoint: checkpoint.value } },
    ).exec();
    if (lock.modifiedCount !== 1) {
      this.log('GENERATION_RECOVERY_SKIPPED', this.context(request, queueState, checkpoint, 'RECOVERY_LOCK_HELD'));
      return;
    }
    this.log('GENERATION_RECOVERY_LOCK_ACQUIRED', this.context(request, queueState, checkpoint, 'ENQUEUE_RESUME'));
    await this.enqueueResume(request, checkpoint, lockId);
  }

  private async enqueueResume(request: GenerationRequest, checkpoint: DurableCheckpoint, lockId: string): Promise<void> {
    const generationRequestId = String(request._id);
    const attempt = Number(request.recoveryAttemptCount ?? 0) + 1;
    const resumeStage = this.resumeStage(request, checkpoint);
    try {
      await this.stages.updateMany(
        { generationRequestId: request._id, status: BookGenerationStageStatus.RUNNING },
        { $set: { status: BookGenerationStageStatus.FAILED_RETRYABLE, nextRetryAt: new Date(), lastErrorCode: 'JOB_STALLED', lastErrorSummary: 'Worker heartbeat expired and no executable queue job exists' } },
      ).exec();
      const execution = await this.backgroundJobs.trigger({
        jobKey: this.jobKey(resumeStage),
        payload: { bookId: String(request.projectId), generationRequestId, resumeCheckpoint: checkpoint.value },
        projectId: String(request.projectId),
        entityType: 'book-generation-recovery',
        entityId: generationRequestId,
        providerKey: 'openai',
        idempotencyKey: `book-generation-zombie-recovery:${generationRequestId}:${lockId}`,
      });
      const executionId = execution?.executionId ?? null;
      const update = await this.requests.updateOne(
        { _id: request._id as Types.ObjectId, recoveryLockId: lockId },
        {
          $set: {
            status: GenerationRequestStatus.QUEUED,
            currentStage: resumeStage,
            recoveryState: 'RECOVERING',
            recoveryLockId: null,
            recoveryLockExpiresAt: null,
            recoveryAttemptCount: attempt,
            activeExecutionId: executionId,
            activeJobId: executionId,
            heartbeatAt: new Date(),
            lastActivityAt: new Date(),
            nextRetryAt: null,
            failureClassification: null,
            executionTerminal: false,
            generationRetryable: false,
            'orchestrationMetadata.currentActivity': 'Recovering generation',
            'orchestrationMetadata.recoveredFromStage': checkpoint.stage,
          },
        },
      ).exec();
      if (update.modifiedCount !== 1) throw new Error('Recovery lock ownership changed before enqueue persistence');
      await this.books.updateOne({ _id: request.projectId }, { $set: { status: BookProjectStatus.GENERATING } }).exec();
      this.log('GENERATION_RESUME_ENQUEUED', this.context(request, { exists: true, executionId, jobId: executionId, state: 'waiting' }, checkpoint, 'RESUME_ENQUEUED'));
    } catch (error) {
      await this.requests.updateOne(
        { _id: request._id as Types.ObjectId, recoveryLockId: lockId },
        { $set: { status: GenerationRequestStatus.FAILED_RECOVERABLE, recoveryState: 'STALE', recoveryLockId: null, recoveryLockExpiresAt: null, failureClassification: 'JOB_STALLED', executionTerminal: true, generationRetryable: true, lastError: `JOB_STALLED: ${this.message(error)}`.slice(0, 500), lastActivityAt: new Date() } },
      ).exec();
      await this.books.updateOne({ _id: request.projectId }, { $set: { status: BookProjectStatus.GENERATION_FAILED } }).exec();
      this.log('GENERATION_RECOVERY_FAILED', this.context(request, { exists: false, executionId: null, jobId: null, state: 'missing' }, checkpoint, 'ENQUEUE_FAILED', error));
    }
  }

  private async reconcileExistingJob(request: GenerationRequest, queueState: QueueState): Promise<void> {
    const running = queueState.state === 'active';
    await this.requests.updateOne(
      { _id: request._id as Types.ObjectId },
      { $set: { status: running ? GenerationRequestStatus.RUNNING : GenerationRequestStatus.QUEUED, activeExecutionId: queueState.executionId, activeJobId: queueState.jobId, recoveryState: 'ACTIVE', lastActivityAt: new Date(), recoveryLockId: null, recoveryLockExpiresAt: null } },
    ).exec();
    this.log('GENERATION_EXISTING_JOB_FOUND', this.context(request, queueState, { safe: true, stage: request.currentStage, value: request.lastDurableCheckpoint, reason: null }, 'DB_RECONCILED'));
  }

  private async markUnrecoverable(request: GenerationRequest, reason: string | null): Promise<void> {
    await this.requests.updateOne(
      { _id: request._id as Types.ObjectId, status: request.status },
      { $set: { status: GenerationRequestStatus.FAILED_NON_RECOVERABLE, recoveryState: 'FAILED_NON_RECOVERABLE', activeExecutionId: null, activeJobId: null, recoveryLockId: null, recoveryLockExpiresAt: null, failureClassification: 'RECOVERY_CHECKPOINT_MISSING', executionTerminal: true, generationRetryable: false, failedStage: request.currentStage, lastError: `RECOVERY_CHECKPOINT_MISSING: ${reason ?? 'No safe durable checkpoint exists'}`, lastActivityAt: new Date() } },
    ).exec();
    await this.books.updateOne({ _id: request.projectId }, { $set: { status: BookProjectStatus.GENERATION_FAILED } }).exec();
    this.log('GENERATION_RECOVERY_SKIPPED', this.context(request, { exists: false, executionId: null, jobId: null, state: 'missing' }, { safe: false, stage: null, value: null, reason }, 'FAILED_NON_RECOVERABLE'));
  }

  private async durableCheckpoint(request: GenerationRequest): Promise<DurableCheckpoint> {
    const [stage, acceptedChapters] = await Promise.all([
      this.stages.findOne({ generationRequestId: request._id, status: BookGenerationStageStatus.COMPLETED }).sort({ sequence: -1, completedAt: -1 }).lean(),
      this.chapters.countDocuments({ generationRequestId: request._id, generationStatus: ChapterGenerationStatus.REVIEWED, reviewStatus: ChapterReviewStatus.PASSED, isDeleted: { $ne: true } }).exec(),
    ]);
    if (acceptedChapters > 0) return { safe: true, stage: GenerationRequestStage.WRITING, value: { ...(request.lastDurableCheckpoint ?? {}), stage: GenerationRequestStage.WRITING, acceptedChapters, progress: request.progress }, reason: null };
    if (stage) return { safe: true, stage: stage.stage, value: { stage: stage.stage, completedAt: stage.completedAt, outputReferenceId: stage.outputReferenceId, progress: request.progress }, reason: null };
    if (request.lastDurableCheckpoint) return { safe: true, stage: String(request.lastDurableCheckpoint.stage ?? request.currentStage) as GenerationRequestStage, value: request.lastDurableCheckpoint, reason: null };
    const setupSafe = [GenerationRequestStage.PREPARED, GenerationRequestStage.RESEARCH].includes(request.currentStage)
      && request.bookSetup && Object.keys(request.bookSetup).length > 0
      && Array.isArray(request.categoryHierarchy) && request.categoryHierarchy.length > 0;
    if (setupSafe) return { safe: true, stage: GenerationRequestStage.PREPARED, value: { stage: GenerationRequestStage.PREPARED, progress: 0, source: 'GENERATION_REQUEST' }, reason: null };
    return { safe: false, stage: null, value: null, reason: 'No completed stage, accepted chapter, or valid prepared generation input was found.' };
  }

  private resumeStage(request: GenerationRequest, checkpoint: DurableCheckpoint): GenerationRequestStage {
    if (this.isFinalizationStage(request.currentStage)) return GenerationRequestStage.FINALIZING;
    if ([GenerationRequestStage.WRITING_READY, GenerationRequestStage.WRITING, GenerationRequestStage.WRITING_COMPLETED].includes(request.currentStage) || checkpoint.stage === GenerationRequestStage.WRITING) return GenerationRequestStage.WRITING;
    return request.currentStage ?? GenerationRequestStage.RESEARCH;
  }

  private jobKey(stage: GenerationRequestStage): string {
    if ([GenerationRequestStage.WRITING_READY, GenerationRequestStage.WRITING, GenerationRequestStage.WRITING_COMPLETED].includes(stage)) return 'book.chapter_generation.write';
    if (this.isFinalizationStage(stage)) return 'book.finalization.review_ready';
    return 'book.research_blueprint.plan';
  }

  private isFinalizationStage(stage: GenerationRequestStage): boolean {
    return [GenerationRequestStage.FINALIZING, GenerationRequestStage.MANUSCRIPT_ASSEMBLY, GenerationRequestStage.CONSISTENCY_REVIEW, GenerationRequestStage.DUPLICATION_REVIEW, GenerationRequestStage.FACTUAL_CONFIDENCE_REVIEW, GenerationRequestStage.FRONT_MATTER_GENERATION, GenerationRequestStage.BACK_MATTER_GENERATION, GenerationRequestStage.LANGUAGE_AND_STYLE_PASS, GenerationRequestStage.FINAL_QUALITY_EVALUATION, GenerationRequestStage.REVIEW_READY].includes(stage);
  }

  private async waitUntilReady(): Promise<void> {
    await Promise.all([this.connection.asPromise(), this.backgroundJobs.waitUntilQueueReady()]);
    if (!this.connection.db) throw new Error('MongoDB connection is unavailable');
    await this.connection.db.admin().ping();
  }

  private async acquireScanLock(lockId: string): Promise<boolean> {
    if (!this.connection.db) return false;
    const now = new Date();
    try {
      const result = await this.connection.db.collection('generation_recovery_locks').updateOne(
        { _id: 'global-scan' as never, $or: [{ expiresAt: { $lt: now } }, { owner: lockId }] },
        { $set: { owner: lockId, expiresAt: new Date(now.getTime() + bookGenerationReliabilityConfig.recoveryLockMs), updatedAt: now } },
        { upsert: true },
      );
      return result.modifiedCount === 1 || result.upsertedCount === 1;
    } catch (error) {
      if (this.isDuplicateKey(error)) return false;
      throw error;
    }
  }

  private async releaseScanLock(lockId: string): Promise<void> {
    if (!this.connection.db) return;
    await this.connection.db.collection('generation_recovery_locks').updateOne({ _id: 'global-scan' as never, owner: lockId }, { $set: { expiresAt: new Date(0), updatedAt: new Date() } });
  }

  private context(request: GenerationRequest, queue: QueueState, checkpoint: DurableCheckpoint, recoveryAction: string, error?: unknown) {
    return {
      bookId: String(request.projectId), generationRequestId: String(request._id), dbStatus: request.status,
      lastActivityAt: request.lastActivityAt ?? request.updatedAt, lastHeartbeatAt: request.heartbeatAt,
      lastDurableCheckpoint: checkpoint.value, bullmqJobId: queue.jobId, bullmqJobState: queue.state,
      recoveryAction, ...(error ? { error: this.message(error) } : {}),
    };
  }

  private log(event: string, data: Record<string, unknown>) { this.logger.log(JSON.stringify({ event, ...data })); }
  private message(error: unknown) { return error instanceof Error ? error.message : String(error ?? 'Unknown recovery error'); }
  private isDuplicateKey(error: unknown) { return Boolean(error && typeof error === 'object' && 'code' in error && Number((error as { code?: unknown }).code) === 11000); }
}

interface DurableCheckpoint {
  safe: boolean;
  stage: GenerationRequestStage | null;
  value: Record<string, unknown> | null;
  reason: string | null;
}
