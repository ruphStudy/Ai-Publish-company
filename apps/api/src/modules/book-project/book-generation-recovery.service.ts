import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { BackgroundJobService } from '../background-jobs/background-job.service';
import { bookGenerationReliabilityConfig } from './config/book-generation-reliability.config';
import { BookGenerationStage, BookGenerationStageStatus } from './entities/book-generation-artifacts.entity';
import { GenerationRequest, GenerationRequestStage, GenerationRequestStatus } from './entities/generation-request.entity';

@Injectable()
export class BookGenerationRecoveryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BookGenerationRecoveryService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private recovering = false;

  constructor(
    @InjectModel(GenerationRequest.name) private readonly requests: Model<GenerationRequest>,
    @InjectModel(BookGenerationStage.name) private readonly stages: Model<BookGenerationStage>,
    private readonly backgroundJobs: BackgroundJobService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.recoverDueWork();
    }, bookGenerationReliabilityConfig.recoveryIntervalMs);
    void this.recoverDueWork();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async recoverDueWork(): Promise<void> {
    if (this.recovering) return;
    this.recovering = true;
    try {
      await this.recoverStaleRunningStages();
      const now = new Date();
      const requests = await this.requests.find({
        status: GenerationRequestStatus.RETRY_PENDING,
        activeExecutionId: null,
        activeJobId: null,
        $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }],
      }).limit(25).exec();
      for (const request of requests) {
        await this.enqueueRequest(request).catch((error) => {
          this.logger.error(`Book generation recovery enqueue failed generationRequestId=${String(request._id)} error=${error instanceof Error ? error.message : 'unknown'}`);
        });
      }
    } finally {
      this.recovering = false;
    }
  }

  private async recoverStaleRunningStages(): Promise<void> {
    const staleBefore = new Date(Date.now() - bookGenerationReliabilityConfig.staleHeartbeatMs);
    await this.stages.updateMany(
      { status: BookGenerationStageStatus.RUNNING, heartbeatAt: { $lt: staleBefore } },
      { $set: { status: BookGenerationStageStatus.FAILED_RETRYABLE, nextRetryAt: new Date(), lastErrorCode: 'STALE_HEARTBEAT', lastErrorSummary: 'Worker heartbeat became stale before completion' } },
    ).exec();
  }

  private async enqueueRequest(request: GenerationRequest): Promise<void> {
    const stage = request.currentStage ?? GenerationRequestStage.RESEARCH;
    const jobKey = this.jobKey(stage);
    const execution = await this.backgroundJobs.trigger({
      jobKey,
      payload: { bookId: String(request.projectId), generationRequestId: String(request._id) },
      projectId: String(request.projectId),
      entityType: 'book-generation-recovery',
      entityId: String(request._id),
      providerKey: 'openai',
      idempotencyKey: `book-generation-auto-retry:${String(request._id)}:${request.retryCount}:${stage}`,
    });
    await this.requests.updateOne(
      { _id: request._id as Types.ObjectId, activeExecutionId: null, activeJobId: null, status: GenerationRequestStatus.RETRY_PENDING },
      { $set: { status: GenerationRequestStatus.QUEUED, activeExecutionId: execution?.executionId ?? null, activeJobId: execution?.executionId ?? null, nextRetryAt: null, heartbeatAt: new Date() } },
    ).exec();
  }

  private jobKey(stage: GenerationRequestStage): string {
    if ([GenerationRequestStage.WRITING_READY, GenerationRequestStage.WRITING, GenerationRequestStage.WRITING_COMPLETED].includes(stage)) return 'book.chapter_generation.write';
    if ([GenerationRequestStage.FINALIZING, GenerationRequestStage.MANUSCRIPT_ASSEMBLY, GenerationRequestStage.CONSISTENCY_REVIEW, GenerationRequestStage.DUPLICATION_REVIEW, GenerationRequestStage.FACTUAL_CONFIDENCE_REVIEW, GenerationRequestStage.FRONT_MATTER_GENERATION, GenerationRequestStage.BACK_MATTER_GENERATION, GenerationRequestStage.LANGUAGE_AND_STYLE_PASS, GenerationRequestStage.FINAL_QUALITY_EVALUATION, GenerationRequestStage.REVIEW_READY].includes(stage)) return 'book.finalization.review_ready';
    return 'book.research_blueprint.plan';
  }
}
