import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { isTransientMongoError, persistenceErrorMessage, withMongoPersistenceRetry } from '../../core/platform/mongodb-persistence-retry';
import { BackgroundJobService } from '../background-jobs/background-job.service';
import { aiWritingConfig } from '../ai-writing/config/ai-writing.config';
import { BookPlanningArtifactRepository } from './book-planning-artifact.repository';
import { BookPlanningAiProvider } from './book-planning-ai.provider';
import { bookGenerationReliabilityConfig, classifyBookGenerationError, nextGenerationRetryAt } from './config/book-generation-reliability.config';
import { bookPlanningConfig } from './config/book-planning.config';
import {
  BookBlueprintStageHandler,
  BookStrategyStageHandler,
  ChapterPlanningStageHandler,
  KnowledgeSynthesisStageHandler,
  OutlineStageHandler,
  ResearchStageHandler,
} from './book-planning-stage.handlers';
import { BookPlanningContext, BookPlanningStageHandler } from './book-planning.types';
import { bookWritingConfig } from './config/book-writing.config';
import { BookProject, BookProjectStage, BookProjectStatus } from './entities/book-project.entity';
import { GenerationRequest, GenerationRequestStage, GenerationRequestStatus } from './entities/generation-request.entity';

interface PlanningRunInput {
  generationRequestId: string;
  bookId: string;
  executionId: string;
  checkpointData?: Record<string, unknown>;
  cancellationRequested: () => Promise<boolean>;
  checkpoint: (data: Record<string, unknown>, progress?: number) => Promise<void>;
}

@Injectable()
export class BookPlanningOrchestrator {
  private readonly logger = new Logger(BookPlanningOrchestrator.name);
  private readonly handlers: BookPlanningStageHandler[];

  constructor(
    @InjectModel(BookProject.name) private readonly books: Model<BookProject>,
    @InjectModel(GenerationRequest.name) private readonly requests: Model<GenerationRequest>,
    private readonly artifacts: BookPlanningArtifactRepository,
    private readonly ai: BookPlanningAiProvider,
    private readonly backgroundJobs: BackgroundJobService,
    research: ResearchStageHandler,
    knowledge: KnowledgeSynthesisStageHandler,
    strategy: BookStrategyStageHandler,
    blueprint: BookBlueprintStageHandler,
    outline: OutlineStageHandler,
    chapterPlanning: ChapterPlanningStageHandler,
  ) {
    this.handlers = [research, knowledge, strategy, blueprint, outline, chapterPlanning].sort((a, b) => a.sequence - b.sequence);
  }

  async run(input: PlanningRunInput): Promise<Record<string, unknown>> {
    const request = await this.requests.findOne({
      _id: new Types.ObjectId(input.generationRequestId),
      projectId: new Types.ObjectId(input.bookId),
    });
    const book = await this.books.findById(input.bookId);
    if (!request || !book) throw new ServiceUnavailableException('Generation request not found');
    if (request.activeJobId && request.activeJobId !== input.executionId && this.isActive(request.status)) {
      throw new ConflictException('Planning job is already active for this generation request');
    }

    await this.markRunning(request, input.executionId);
    const context = this.buildContext(request, book);
    const completedStageReferences = this.referenceMap(input.checkpointData?.completedStageReferences);

    try {
      for (const handler of this.handlers) {
        if (await this.cancelIfRequested(request.id, input.cancellationRequested)) {
          return { status: GenerationRequestStatus.CANCELLED };
        }

        const existing = await this.artifacts.completedStage(request._id as Types.ObjectId, handler.stage);
        if (existing?.outputReferenceId) {
          this.logger.log(`Skipping completed book planning stage ${handler.stage} for request ${request.id}`);
          completedStageReferences[handler.stage] = String(existing.outputReferenceId);
          await input.checkpoint({ currentStage: handler.stage, completedStageReferences }, this.progress(handler.stage));
          continue;
        }

        const inputReferenceIds = Object.values(completedStageReferences);
        this.logger.log(`Starting book planning stage ${handler.stage} for request ${request.id}`);
        await this.artifacts.beginStage({
          bookId: request.projectId,
          generationRequestId: request._id as Types.ObjectId,
          stage: handler.stage,
          sequence: handler.sequence,
          promptTemplateKey: handler.promptTemplateKey,
          promptVersion: bookPlanningConfig.promptVersion,
          provider: this.ai.providerKey(),
          model: this.ai.model(handler.stage),
          generationParameters: this.ai.parameters(),
          inputReferenceIds,
        });

        await this.requests.updateOne({ _id: request._id }, { $set: { currentStage: handler.stage, progress: this.progress(handler.stage) } });
        await this.books.updateOne({ _id: request.projectId }, { $set: { status: BookProjectStatus.GENERATING, currentStage: this.toBookStage(handler.stage), progress: this.progress(handler.stage) } });

        try {
          const result = await this.executeStage(handler, { ...context, currentStage: handler.stage, completedStageReferences }, inputReferenceIds);
          completedStageReferences[handler.stage] = result.outputReferenceId;
          await this.artifacts.completeStage(request._id as Types.ObjectId, handler.stage, result.outputReferenceId);
          this.logger.log(`Completed book planning stage ${handler.stage} for request ${request.id}`);
          const totalChapters = handler.stage === GenerationRequestStage.CHAPTER_PLANNING ? result.childReferenceIds?.length ?? 0 : undefined;
          await this.requests.updateOne(
            { _id: request._id },
            { $set: { currentStage: handler.stage, progress: this.progress(handler.stage), ...(totalChapters !== undefined ? { totalChapters } : {}) } },
          );
          await input.checkpoint({ currentStage: handler.stage, completedStageReferences }, this.progress(handler.stage));
        } catch (error) {
          const retryCount = (request.retryCount ?? 0) + 1;
          const classified = classifyBookGenerationError(error);
          const terminal = !classified.retryable || retryCount >= bookGenerationReliabilityConfig.maxAttempts;
          await this.persistFailure(
            'artifacts.failStage',
            error,
            input,
            handler.stage,
            () => this.artifacts.failStage(request._id as Types.ObjectId, handler.stage, error, terminal, retryCount),
          );
          this.logger.error(`Book planning stage ${handler.stage} failed for request ${request.id}: ${error instanceof Error ? error.message : 'Unknown error'}`);
          throw error;
        }
      }

      const totalChapters = await this.countChapterPlans(request._id as Types.ObjectId);
      await this.requests.updateOne(
        { _id: request._id },
        {
          $set: {
            status: GenerationRequestStatus.RUNNING,
            currentStage: GenerationRequestStage.WRITING_READY,
            progress: bookPlanningConfig.completionProgress,
            totalChapters,
            completedChapters: 0,
            planningCompletedAt: new Date(),
          activeJobId: null,
          activeExecutionId: null,
          nextRetryAt: null,
          heartbeatAt: new Date(),
          failedStage: null,
          lastError: null,
          },
        },
      );
      await this.books.updateOne(
        { _id: request.projectId },
        { $set: { status: BookProjectStatus.GENERATING, currentStage: BookProjectStage.WRITING, progress: bookPlanningConfig.completionProgress } },
      );
      await this.backgroundJobs.trigger({
        jobKey: bookWritingConfig.jobKey,
        payload: { bookId: String(request.projectId), generationRequestId: String(request._id) },
        projectId: String(request.projectId),
        providerKey: this.ai.providerKey(),
        entityType: 'book-writing',
        entityId: String(request._id),
        idempotencyKey: `book-writing:${request._id}`,
      });
      return { status: GenerationRequestStatus.RUNNING, currentStage: GenerationRequestStage.WRITING_READY, progress: bookPlanningConfig.completionProgress, totalChapters };
    } catch (error) {
      const latest = await this.persistFailure(
        'requests.findById',
        error,
        input,
        request.currentStage,
        () => this.requests.findById(request._id).lean().exec(),
      );
      if (latest?.status === GenerationRequestStatus.CANCELLED) throw error;
      await this.persistFailure(
        'markFailure',
        error,
        input,
        latest?.currentStage ?? request.currentStage,
        () => this.markFailure(request, error),
      );
      throw error;
    }
  }

  private async markRunning(request: GenerationRequest, executionId: string) {
    await this.requests.updateOne(
      { _id: request._id },
      {
        $set: {
          status: GenerationRequestStatus.RUNNING,
          activeJobId: executionId,
          activeExecutionId: executionId,
          heartbeatAt: new Date(),
          nextRetryAt: null,
          startedAt: request.startedAt ?? new Date(),
          orchestrationVersion: bookPlanningConfig.orchestrationVersion,
          failedStage: null,
          lastError: null,
        },
      },
    );
    await this.books.updateOne(
      { _id: request.projectId },
      { $set: { status: BookProjectStatus.GENERATING, currentStage: BookProjectStage.RESEARCH } },
    );
  }

  private buildContext(request: GenerationRequest, book: BookProject): BookPlanningContext {
    const setup = request.bookSetup ?? {};
    const categoryBreadcrumb = Array.isArray(request.categoryHierarchy) ? request.categoryHierarchy : [];
    const requestedLength = this.stringValue(setup.bookLength) ?? 'standard';
    const lengthProfile = bookPlanningConfig.lengthProfiles[requestedLength.toLowerCase() as keyof typeof bookPlanningConfig.lengthProfiles] ?? bookPlanningConfig.lengthProfiles.standard;
    return {
      authorId: String(request.createdBy),
      bookId: String(request.projectId),
      generationRequestId: String(request._id),
      categoryId: String(book.categoryId),
      categoryBreadcrumb,
      bookTitle: this.stringValue(setup.title) ?? book.title,
      language: this.stringValue(setup.language) ?? book.language,
      requestedLength,
      lengthProfile,
      targetAudience: this.stringValue(setup.targetAudience) ?? book.targetAudience ?? 'General readers',
      writingStyle: this.stringValue(setup.writingStyle) ?? book.writingStyle ?? 'Professional',
      additionalInstructions: this.stringValue(setup.additionalInstructions) ?? undefined,
      provider: this.ai.providerKey(),
      model: this.ai.model(),
      currentStage: request.currentStage,
      completedStageReferences: {},
      generationVersion: 1,
      attempt: (request.retryCount ?? 0) + 1,
      bookType: this.resolveBookType(categoryBreadcrumb),
    };
  }

  private resolveBookType(categoryBreadcrumb: Array<Record<string, unknown>>) {
    const metadataProfile = categoryBreadcrumb
      .map((item) => item.generationProfile ?? item.bookType)
      .find((value): value is string => typeof value === 'string' && Boolean(value.trim()));
    return metadataProfile?.trim() ?? process.env.BOOK_PLANNING_DEFAULT_PROFILE ?? 'nonfiction';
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
    const latest = await this.requests.findById(request._id).lean();
    const failedStage = latest?.currentStage ?? request.currentStage;
    const retryCount = (request.retryCount ?? 0) + 1;
    const legacyMaxRetries = Number(process.env.BOOK_PLANNING_MAX_RETRIES ?? aiWritingConfig.retry.maxRetries);
    const maxRetries = Math.max(bookGenerationReliabilityConfig.maxAttempts, legacyMaxRetries);
    const classified = classifyBookGenerationError(error);
    const terminal = !classified.retryable || retryCount >= maxRetries;
    const nextRetryAt = terminal ? null : nextGenerationRetryAt(retryCount);
    await this.requests.updateOne(
      { _id: request._id },
      {
        $set: {
          status: terminal ? GenerationRequestStatus.DEAD_LETTERED : GenerationRequestStatus.RETRY_PENDING,
          retryCount,
          failedStage,
          failureClassification: classified.code,
          executionTerminal: terminal,
          generationRetryable: classified.generationRetryable,
          lastError: `${classified.code}: ${classified.summary}`.slice(0, 500),
          nextRetryAt,
          heartbeatAt: new Date(),
          activeJobId: null,
          activeExecutionId: null,
        },
      },
    );
    if (terminal) {
      await this.books.updateOne({ _id: request.projectId }, { $set: { status: BookProjectStatus.GENERATION_FAILED } });
    }
    this.logger.error(`Book planning failed at stage ${failedStage} for request ${request.id} retryable=${classified.retryable} retryCount=${retryCount} maxRetries=${maxRetries} nextRetryAt=${nextRetryAt?.toISOString() ?? 'none'} classification=${classified.code}: ${classified.summary}`);
  }

  private isActive(status: GenerationRequestStatus) {
    return [GenerationRequestStatus.QUEUED, GenerationRequestStatus.RUNNING, GenerationRequestStatus.RETRY_PENDING].includes(status);
  }

  private progress(stage: GenerationRequestStage) {
    return bookPlanningConfig.progress[stage as keyof typeof bookPlanningConfig.progress] ?? 0;
  }

  private toBookStage(stage: GenerationRequestStage): BookProjectStage {
    if (stage === GenerationRequestStage.KNOWLEDGE_SYNTHESIS) return BookProjectStage.KNOWLEDGE;
    if (stage === GenerationRequestStage.BOOK_STRATEGY || stage === GenerationRequestStage.BOOK_BLUEPRINT) return BookProjectStage.BLUEPRINT;
    return stage as unknown as BookProjectStage;
  }

  private async executeStage(handler: BookPlanningStageHandler, context: BookPlanningContext, inputReferenceIds: string[]) {
    const timeoutMs = Math.max(bookPlanningConfig.stageTimeoutMs, this.ai.parameters().timeoutMs + 60000);
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const heartbeat = setInterval(() => {
      this.artifacts.heartbeat(new Types.ObjectId(context.generationRequestId), handler.stage)
        .catch((error) => this.logger.warn(`Planning stage heartbeat failed generationRequestId=${context.generationRequestId} stage=${handler.stage} error=${error instanceof Error ? error.message : 'unknown'}`));
    }, bookGenerationReliabilityConfig.heartbeatIntervalMs);

    try {
      return await Promise.race([
        handler.handle(context, inputReferenceIds),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new ServiceUnavailableException(`STAGE_TIMEOUT stage=${handler.stage} timeoutMs=${timeoutMs} elapsedMs=${Date.now() - startedAt}`));
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
      clearInterval(heartbeat);
    }
  }

  private referenceMap(value: unknown): Record<string, string> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  }

  private stringValue(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }

  private async countChapterPlans(generationRequestId: Types.ObjectId) {
    return this.artifacts.countChapterPlans(generationRequestId);
  }

  private async persistFailure<T>(
    operation: string,
    originalError: unknown,
    input: PlanningRunInput,
    stage: GenerationRequestStage | string,
    action: () => Promise<T>,
  ): Promise<T | undefined> {
    try {
      return await withMongoPersistenceRetry(
        { operation, executionId: input.executionId, generationRequestId: input.generationRequestId, stage: String(stage) },
        action,
        {
          onRetry: (persistenceError, persistenceAttempt) => this.logger.warn(JSON.stringify({
            level: 'WARN',
            event: 'GENERATION_FAILURE_PERSISTENCE_RETRY',
            executionId: input.executionId,
            generationRequestId: input.generationRequestId,
            stage,
            operation,
            originalError: persistenceErrorMessage(originalError),
            persistenceError: persistenceErrorMessage(persistenceError),
            persistenceAttempt,
            classification: 'DATABASE_TRANSIENT',
          })),
        },
      );
    } catch (persistenceError) {
      const transient = isTransientMongoError(persistenceError);
      this.logger.error(JSON.stringify({
        level: 'CRITICAL',
        event: 'GENERATION_FAILURE_PERSISTENCE_UNAVAILABLE',
        executionId: input.executionId,
        generationRequestId: input.generationRequestId,
        stage,
        operation,
        originalError: persistenceErrorMessage(originalError),
        persistenceError: persistenceErrorMessage(persistenceError),
        persistenceAttempt: transient ? 3 : 1,
        classification: transient ? 'DATABASE_TRANSIENT' : 'DATABASE_PERSISTENCE_ERROR',
      }));
      return undefined;
    }
  }
}
