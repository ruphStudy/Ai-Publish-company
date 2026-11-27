import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { persistenceErrorMessage, withMongoPersistenceRetry } from '../../core/platform/mongodb-persistence-retry';
import { BackgroundJobService } from '../background-jobs/background-job.service';
import { aiWritingConfig } from '../ai-writing/config/ai-writing.config';
import { BookChapterGenerationService } from './book-chapter-generation.service';
import { BookWritingAiProvider } from './book-writing-ai.provider';
import { BookWritingRepository } from './book-writing.repository';
import { bookWritingConfig, calculateWritingSubstageProgress, WritingSubstage } from './config/book-writing.config';
import { effectiveChapterLimit, selectGenerationChapters, shouldGenerateChapter } from './config/book-generation-chapter-limit.config';
import { bookFinalizationConfig } from './config/book-finalization.config';
import { bookGenerationReliabilityConfig, classifyBookGenerationError, nextGenerationRetryAt } from './config/book-generation-reliability.config';
import { BookProject, BookProjectStage, BookProjectStatus } from './entities/book-project.entity';
import { GenerationRequest, GenerationRequestStage, GenerationRequestStatus } from './entities/generation-request.entity';

interface WritingRunInput {
  bookId: string;
  generationRequestId: string;
  executionId: string;
  cancellationRequested: () => Promise<boolean>;
  checkpoint: (data: Record<string, unknown>, progress?: number) => Promise<void>;
}

@Injectable()
export class BookWritingOrchestrator {
  private readonly logger = new Logger(BookWritingOrchestrator.name);
  private readonly writingSubstageProgress = new Map<string, number>();

  constructor(
    @InjectModel(BookProject.name) private readonly books: Model<BookProject>,
    @InjectModel(GenerationRequest.name) private readonly requests: Model<GenerationRequest>,
    private readonly repository: BookWritingRepository,
    private readonly chapters: BookChapterGenerationService,
    private readonly ai: BookWritingAiProvider,
    private readonly backgroundJobs: BackgroundJobService,
  ) {}

  async run(input: WritingRunInput): Promise<Record<string, unknown>> {
    const request = await this.requests.findOne({ _id: new Types.ObjectId(input.generationRequestId), projectId: new Types.ObjectId(input.bookId) });
    const book = await this.books.findById(input.bookId);
    if (!request || !book) throw new ServiceUnavailableException('Generation request not found');
    if (request.currentStage !== GenerationRequestStage.WRITING_READY && request.currentStage !== GenerationRequestStage.WRITING) {
      throw new ServiceUnavailableException('Book is not ready for chapter writing');
    }
    if (book.status !== BookProjectStatus.GENERATING) throw new ServiceUnavailableException('Book is not generating');
    if (request.activeJobId && request.activeJobId !== input.executionId && this.isActive(request.status)) {
      throw new ConflictException('Chapter generation job is already active for this book');
    }

    await this.markRunning(request, input.executionId);
    const generationRequestId = request._id as Types.ObjectId;
    const bookId = request.projectId;
    const planningContext = await this.repository.planningContext(generationRequestId);
    const allChapterPlans = await this.repository.chapterPlansForRequest(generationRequestId);
    if (!allChapterPlans.length) throw new ServiceUnavailableException('No chapter plans found');
    const selection = selectGenerationChapters(allChapterPlans, effectiveChapterLimit(request.maxChaptersLimit, request.isTestLimited));
    const chapterPlans = selection.chapters;
    const chapterKeys = chapterPlans.map((plan) => String((plan.data as Record<string, unknown>).stableChapterKey ?? plan.artifactKey));

    try {
      await this.requests.updateOne({ _id: request._id }, { $set: { totalChapters: chapterPlans.length, plannedTotalChapters: allChapterPlans.length, isTestLimited: selection.isTestLimited, maxChaptersLimit: selection.maxChaptersLimit } });

      for (const [chapterIndex, plan] of chapterPlans.entries()) {
        if (await this.cancelIfRequested(request.id, input.cancellationRequested)) return { status: GenerationRequestStatus.CANCELLED };
        const data = plan.data as Record<string, unknown>;
        const chapterKey = String(data.stableChapterKey ?? plan.artifactKey);
        const chapterNumber = Number(data.chapterNumber);
        const existing = await this.repository.reviewedChapter(generationRequestId, chapterKey);
        if (shouldGenerateChapter(existing)) {
          const previous = await this.repository.previousReviewedChapter(generationRequestId, chapterNumber);
          let generated = false;
          let lastError: unknown = null;
          for (let attempt = 0; attempt <= bookWritingConfig.chapterMaxRetries && !generated; attempt += 1) {
            try {
              await this.executeChapterGeneration({
                bookId,
                generationRequestId,
                chapterPlan: plan,
                chapterPlanId: plan._id as Types.ObjectId,
                planningContext: { ...planningContext, bookSetup: request.bookSetup, categoryHierarchy: request.categoryHierarchy, publishingProfile: book.publishingProfile, language: book.language, targetAudience: book.targetAudience, writingStyle: book.writingStyle },
                previousChapter: previous as Record<string, unknown> | null,
                substage: (stage) => this.updateWritingSubstage(request, bookId, input, stage, chapterIndex, chapterPlans.length, data.title ?? `Chapter ${chapterNumber}`),
              });
              generated = true;
            } catch (error) {
              lastError = error;
              await this.persistFailure('repository.markFailed', error, input, () => this.repository.markFailed(generationRequestId, chapterKey, error));
              if (error instanceof Error && error.message.includes('STRUCTURED_CHAPTER_VALIDATION_FAILED')) throw error;
            }
          }
          if (!generated) throw lastError instanceof Error ? lastError : new ServiceUnavailableException('Chapter generation failed');
        }

        const completedChapters = await this.repository.countReviewedChapters(generationRequestId, chapterKeys);
        const progress = this.progress(completedChapters, chapterPlans.length);
        await this.requests.updateOne(
          { _id: request._id },
          {
            $set: {
              currentStage: GenerationRequestStage.WRITING,
              progress,
              completedChapters,
              totalChapters: chapterPlans.length,
              orchestrationMetadata: {
                ...request.orchestrationMetadata,
                currentActivity: 'Writing your book',
                currentChapterTitle: data.title ?? `Chapter ${chapterNumber}`,
                remainingChapters: Math.max(chapterPlans.length - completedChapters, 0),
                isTestLimited: selection.isTestLimited,
                maxChaptersLimit: selection.maxChaptersLimit,
              },
            },
          },
        );
        await this.books.updateOne({ _id: bookId }, { $set: { status: BookProjectStatus.GENERATING, currentStage: BookProjectStage.WRITING, progress } });
        await input.checkpoint({ currentStage: GenerationRequestStage.WRITING, completedChapters, totalChapters: chapterPlans.length, currentChapterTitle: data.title ?? null }, progress);
      }

      await this.requests.updateOne(
        { _id: request._id },
        {
          $set: {
            currentStage: GenerationRequestStage.WRITING_COMPLETED,
            status: GenerationRequestStatus.RUNNING,
            progress: bookWritingConfig.progressComplete,
            completedChapters: chapterPlans.length,
            totalChapters: chapterPlans.length,
            activeJobId: null,
            activeExecutionId: null,
            failedStage: null,
            lastError: null,
            orchestrationMetadata: { ...request.orchestrationMetadata, currentActivity: 'Preparing your book for review', remainingChapters: 0, isTestLimited: selection.isTestLimited, maxChaptersLimit: selection.maxChaptersLimit },
          },
        },
      );
      await this.books.updateOne({ _id: bookId }, { $set: { status: BookProjectStatus.GENERATING, currentStage: BookProjectStage.QUALITY_REVIEW, progress: bookWritingConfig.progressComplete } });
      await this.enqueueNextPhase(request, input.executionId);
      return { status: GenerationRequestStatus.RUNNING, currentStage: GenerationRequestStage.WRITING_COMPLETED, progress: bookWritingConfig.progressComplete, totalChapters: chapterPlans.length, completedChapters: chapterPlans.length };
    } catch (error) {
      const latest = await this.persistFailure('requests.findById', error, input, () => this.requests.findById(request._id).lean().exec());
      if (latest?.status === GenerationRequestStatus.CANCELLED) throw error;
      await this.persistFailure('markFailure', error, input, () => this.markFailure(request, error));
      throw error;
    }
  }

  private async markRunning(request: GenerationRequest, executionId: string) {
    await this.requests.updateOne(
      { _id: request._id },
      { $set: { status: GenerationRequestStatus.RUNNING, currentStage: GenerationRequestStage.WRITING, activeJobId: executionId, activeExecutionId: executionId, heartbeatAt: new Date(), nextRetryAt: null, startedAt: request.startedAt ?? new Date(), orchestrationVersion: bookWritingConfig.orchestrationVersion, failedStage: null, lastError: null } },
    );
  }

  private async executeChapterGeneration(input: Parameters<BookChapterGenerationService['generateReviewedChapter']>[0]) {
    const timeoutMs = Math.max(bookWritingConfig.chapterTimeoutMs, this.ai.parameters().timeoutMs + 60000);
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      return await Promise.race([
        this.chapters.generateReviewedChapter(input),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new ServiceUnavailableException(`WRITING_STAGE_TIMEOUT stage=${GenerationRequestStage.WRITING} timeoutMs=${timeoutMs} elapsedMs=${Date.now() - startedAt}`));
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private progress(completedChapters: number, totalChapters: number) {
    if (!totalChapters) return bookWritingConfig.progressStart;
    const span = bookWritingConfig.progressComplete - bookWritingConfig.progressStart;
    return Math.min(bookWritingConfig.progressComplete, Math.round(bookWritingConfig.progressStart + (completedChapters / totalChapters) * span));
  }

  private async updateWritingSubstage(
    request: GenerationRequest, bookId: Types.ObjectId, input: WritingRunInput,
    stage: WritingSubstage, chapterIndex: number, totalChapters: number, title: unknown,
  ) {
    const progressKey = `${input.executionId}:${chapterIndex}`;
    const progress = calculateWritingSubstageProgress(stage, chapterIndex, totalChapters, Math.max(Number(request.progress ?? bookWritingConfig.progressStart), this.writingSubstageProgress.get(progressKey) ?? bookWritingConfig.progressStart));
    this.writingSubstageProgress.set(progressKey, progress);
    await Promise.all([
      this.requests.updateOne({ _id: request._id }, { $max: { progress }, $set: { 'orchestrationMetadata.currentActivity': 'Writing your book', 'orchestrationMetadata.currentWritingSubstage': stage, 'orchestrationMetadata.currentChapterTitle': String(title) } }).exec(),
      this.books.updateOne({ _id: bookId }, { $max: { progress }, $set: { currentStage: BookProjectStage.WRITING } }).exec(),
    ]);
    await input.checkpoint({ currentStage: GenerationRequestStage.WRITING, currentWritingSubstage: stage, currentChapterTitle: String(title) }, progress);
  }

  private async cancelIfRequested(requestId: string, cancellationRequested: () => Promise<boolean>) {
    const request = await this.requests.findById(requestId);
    if (request?.status === GenerationRequestStatus.CANCELLED || await cancellationRequested()) {
      await this.requests.updateOne({ _id: new Types.ObjectId(requestId) }, { $set: { status: GenerationRequestStatus.CANCELLED, cancelledAt: new Date(), activeJobId: null, activeExecutionId: null } });
      return true;
    }
    return false;
  }

  private async markFailure(request: GenerationRequest, error: unknown) {
    const retryCount = (request.retryCount ?? 0) + 1;
    const maxRetries = Math.max(bookGenerationReliabilityConfig.maxAttempts, Number(process.env.BOOK_WRITING_MAX_RETRIES ?? aiWritingConfig.retry.maxRetries));
    const classified = classifyBookGenerationError(error);
    const terminal = !classified.retryable || retryCount >= maxRetries;
    const nextRetryAt = terminal ? null : nextGenerationRetryAt(retryCount);
    await this.requests.updateOne(
      { _id: request._id },
      { $set: { status: terminal ? GenerationRequestStatus.DEAD_LETTERED : GenerationRequestStatus.RETRY_PENDING, retryCount, failedStage: GenerationRequestStage.WRITING, failureClassification: classified.code, executionTerminal: terminal, generationRetryable: classified.generationRetryable, lastError: `${classified.code}: ${classified.summary}`.slice(0, 500), nextRetryAt, heartbeatAt: new Date(), activeJobId: null, activeExecutionId: null } },
    );
    if (terminal) await this.books.updateOne({ _id: request.projectId }, { $set: { status: BookProjectStatus.GENERATION_FAILED } });
  }

  private isActive(status: GenerationRequestStatus) {
    return [GenerationRequestStatus.QUEUED, GenerationRequestStatus.RUNNING, GenerationRequestStatus.RETRY_PENDING].includes(status);
  }

  private async enqueueNextPhase(request: GenerationRequest, executionId: string) {
    const nextJobKey = process.env.BOOK_005_JOB_KEY ?? bookFinalizationConfig.jobKey;
    if (!nextJobKey) return;
    try {
      await this.backgroundJobs.trigger({ jobKey: nextJobKey, payload: { bookId: String(request.projectId), generationRequestId: String(request._id) }, projectId: String(request.projectId), entityType: 'book-review', entityId: String(request._id), idempotencyKey: `book-review:${request._id}`, providerKey: this.ai.providerKey(), correlationId: executionId });
    } catch {
      return;
    }
  }

  private async persistFailure<T>(operation: string, originalError: unknown, input: WritingRunInput, action: () => Promise<T>): Promise<T | undefined> {
    try {
      return await withMongoPersistenceRetry(
        { operation, executionId: input.executionId, generationRequestId: input.generationRequestId, stage: GenerationRequestStage.WRITING },
        action,
        {
          onRetry: (persistenceError, persistenceAttempt) => this.logger.warn(JSON.stringify({
            level: 'WARN', event: 'GENERATION_FAILURE_PERSISTENCE_RETRY', executionId: input.executionId,
            generationRequestId: input.generationRequestId, stage: GenerationRequestStage.WRITING, operation,
            originalError: persistenceErrorMessage(originalError), persistenceError: persistenceErrorMessage(persistenceError),
            persistenceAttempt, classification: 'DATABASE_TRANSIENT',
          })),
        },
      );
    } catch (persistenceError) {
      this.logger.error(JSON.stringify({
        level: 'CRITICAL', event: 'GENERATION_FAILURE_PERSISTENCE_UNAVAILABLE', executionId: input.executionId,
        generationRequestId: input.generationRequestId, stage: GenerationRequestStage.WRITING, operation,
        originalError: persistenceErrorMessage(originalError), persistenceError: persistenceErrorMessage(persistenceError),
        persistenceAttempt: 3, classification: 'DATABASE_TRANSIENT',
      }));
      return undefined;
    }
  }
}
