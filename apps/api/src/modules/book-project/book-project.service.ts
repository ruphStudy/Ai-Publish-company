import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { randomUUID } from 'node:crypto';

import {
  BookProjectQueryDto,
  BookProjectResponseDto,
  CreateGenerationRequestDto,
  CreateBookProjectDto,
  PaginatedBookProjectResponseDto,
  UpdateBookProjectDto,
} from './dto';
import { BookProjectFactory } from './book-project.factory';
import { BookProjectMapper } from './book-project.mapper';
import { BookProjectRepository } from './book-project.repository';
import { BookProjectValidator } from './book-project.validator';
import { User, UserRole } from '../auth/entities/user.entity';
import { BookProjectStage, BookProjectStatus } from './entities/book-project.entity';
import { GenerationRequest, GenerationRequestStage, GenerationRequestStatus } from './entities/generation-request.entity';
import { BackgroundJobService } from '../background-jobs/background-job.service';
import { BookGenerationStage, BookGenerationStageStatus, BookGenerationUnitType, ChapterGenerationStatus, ChapterReviewStatus, GeneratedChapter } from './entities/book-generation-artifacts.entity';
import { PublishingProfileRegistry } from './publishing-profile.registry';
import { evaluateGenerationRetry, inferFailureClassification, retryChapterTotal } from './generation-retry-policy';
import { generationRecoveryPresentation } from './generation-recovery-status';

@Injectable()
export class BookProjectService {
  constructor(
    private readonly repository: BookProjectRepository,
    private readonly factory: BookProjectFactory,
    private readonly validator: BookProjectValidator,
    private readonly mapper: BookProjectMapper,
    private readonly backgroundJobs: BackgroundJobService,
    private readonly publishingProfiles: PublishingProfileRegistry,
    @InjectModel(GenerationRequest.name)
    private readonly generationRequestModel: Model<GenerationRequest>,
    @InjectModel(GeneratedChapter.name)
    private readonly generatedChapterModel: Model<GeneratedChapter>,
    @InjectModel(BookGenerationStage.name)
    private readonly generationStageModel: Model<BookGenerationStage>,
  ) {}

  async create(
    dto: CreateBookProjectDto,
    userId: string,
  ): Promise<BookProjectResponseDto> {
    const references = await this.validator.validateReferences(
      dto.categoryId,
      dto.subCategoryId,
    );

    if (!references.valid) {
      throw new BadRequestException(references.errors);
    }

    const metadata = this.validator.validateMetadata(dto.metadata ?? {});

    if (!metadata.valid) {
      throw new BadRequestException(metadata.errors);
    }

    const projectCode = await this.generateUniqueProjectCode();
    const ownerId = new Types.ObjectId(userId);

    const project = await this.repository.create(
      {
        ...dto,
        projectCode,
        ownerId,
      },
      new Types.ObjectId(userId),
    );

    return this.mapper.toResponse(project);
  }

  async createGenerationRequest(dto: CreateGenerationRequestDto, user: User) {
    const selectedCategory = dto.categoryHierarchy.at(-1);
    if (!selectedCategory) {
      throw new BadRequestException('A final selected category is required');
    }

    const now = new Date();
    const title = dto.bookSetup.title?.trim() || `Untitled ${selectedCategory.name} Book`;
    const project = await this.create(
      {
        title,
        description: dto.bookSetup.additionalInstructions || undefined,
        categoryId: selectedCategory.id,
        language: dto.bookSetup.language,
        targetMarket: 'US',
        targetAudience: dto.bookSetup.targetAudience,
        writingStyle: dto.bookSetup.writingStyle,
        publishingProfile: this.publishingProfiles.get(dto.categoryHierarchy.map((item) => item.name).join(' ')).key,
        status: BookProjectStatus.DRAFT,
        currentStage: BookProjectStage.PROJECT_CREATED,
        progress: 0,
        targetPlatforms: [],
        tags: ['author-generated'],
        metadata: {
          source: 'AUTHOR_GENERATE_BOOK',
          categoryHierarchy: dto.categoryHierarchy,
          bookSetup: dto.bookSetup,
          generationRequest: {
            workflowVersion: String(dto.orchestrationMetadata?.workflowVersion ?? 'book-generation-v1'),
            generationStrategy: String(dto.orchestrationMetadata?.generationStrategy ?? 'AUTHOR_GUIDED_SETUP'),
            currentStage: GenerationRequestStage.PREPARED,
            progress: 0,
            retryCount: 0,
            preparedAt: now.toISOString(),
          },
        },
      },
      user.id,
    );

    const generationRequest = await this.generationRequestModel.create({
      projectId: new Types.ObjectId(project.id),
      createdBy: new Types.ObjectId(user.id),
      status: GenerationRequestStatus.PENDING,
      workflowVersion: String(dto.orchestrationMetadata?.workflowVersion ?? 'book-generation-v1'),
      generationStrategy: String(dto.orchestrationMetadata?.generationStrategy ?? 'AUTHOR_GUIDED_SETUP'),
      currentStage: GenerationRequestStage.PREPARED,
      progress: 0,
      retryCount: 0,
      categoryHierarchy: dto.categoryHierarchy,
      bookSetup: dto.bookSetup,
      orchestrationMetadata: {
        currentStage: GenerationRequestStage.PREPARED,
        progress: 0,
        retryCount: 0,
        timestamps: {
          createdAt: now.toISOString(),
          preparedAt: now.toISOString(),
        },
        ...(dto.orchestrationMetadata ?? {}),
      },
    });

    await this.repository.update(
      project.id,
      {
        status: BookProjectStatus.GENERATING,
        currentStage: BookProjectStage.RESEARCH,
        progress: 0,
      } as UpdateBookProjectDto,
      new Types.ObjectId(user.id),
    );

    const execution = await this.backgroundJobs.trigger(
      {
        jobKey: 'book.research_blueprint.plan',
        payload: {
          bookId: project.id,
          generationRequestId: String(generationRequest._id),
        },
        projectId: project.id,
        providerKey: 'openai',
        entityType: 'book-planning',
        entityId: String(generationRequest._id),
        idempotencyKey: `book-planning:${generationRequest._id}`,
      },
      user.id,
    );

    await this.generationRequestModel.updateOne(
      { _id: generationRequest._id },
      {
        $set: {
          status: GenerationRequestStatus.QUEUED,
          activeExecutionId: execution?.executionId ?? null,
          activeJobId: execution?.executionId ?? null,
          orchestrationVersion: 'book-planning-v1',
          orchestrationMetadata: {
            ...generationRequest.orchestrationMetadata,
            currentStage: GenerationRequestStage.PREPARED,
            progress: 0,
            retryCount: 0,
            executionId: execution?.executionId ?? null,
            queuedAt: new Date().toISOString(),
          },
        },
      },
    );

    const updatedProject = await this.findOne(project.id, user);

    return {
      project: updatedProject,
      generationRequest: {
        id: String(generationRequest._id),
        projectId: project.id,
        status: GenerationRequestStatus.QUEUED,
        workflowVersion: generationRequest.workflowVersion,
        generationStrategy: generationRequest.generationStrategy,
        currentStage: generationRequest.currentStage,
        progress: generationRequest.progress,
        retryCount: generationRequest.retryCount,
        createdAt: generationRequest.createdAt,
        updatedAt: generationRequest.updatedAt,
      },
    };
  }

  async generationStatus(projectId: string, user: User) {
    const project = await this.findOne(projectId, user);
    const request = await this.generationRequestModel
      .findOne({ projectId: new Types.ObjectId(projectId) })
      .sort({ createdAt: -1 })
      .lean();

    const planningStages = [
      GenerationRequestStage.RESEARCH,
      GenerationRequestStage.KNOWLEDGE_SYNTHESIS,
      GenerationRequestStage.BOOK_STRATEGY,
      GenerationRequestStage.BOOK_BLUEPRINT,
      GenerationRequestStage.OUTLINE,
      GenerationRequestStage.CHAPTER_PLANNING,
    ];
    const [completedPlanningStages, reviewedChapters, currentChapterRecord, lastDurableStage] = request
      ? await Promise.all([
          this.generationStageModel
            .find({
              generationRequestId: request._id,
              unitType: BookGenerationUnitType.PLANNING_STAGE,
              stage: { $in: planningStages },
              status: BookGenerationStageStatus.COMPLETED,
            })
            .select({ stage: 1 })
            .lean(),
          this.generatedChapterModel.countDocuments({
            generationRequestId: request._id,
            generationStatus: ChapterGenerationStatus.REVIEWED,
            reviewStatus: ChapterReviewStatus.PASSED,
            isDeleted: { $ne: true },
          }),
          this.generatedChapterModel.findOne({ generationRequestId: request._id, isDeleted: { $ne: true } }).sort({ updatedAt: -1 }).lean(),
          this.generationStageModel.findOne({ generationRequestId: request._id, status: BookGenerationStageStatus.COMPLETED }).sort({ sequence: -1, completedAt: -1 }).lean(),
        ])
      : [[], 0, null, null];
    const completedPlanningStepSet = new Set(completedPlanningStages.map((stage) => stage.stage));
    const completedPlanningSteps = planningStages.filter((stage) => completedPlanningStepSet.has(stage)).length;
    const chapterPlanningComplete = completedPlanningStepSet.has(GenerationRequestStage.CHAPTER_PLANNING);
    const planningActivities = [
      'Researching your topic',
      'Organizing knowledge',
      'Creating book strategy',
      'Designing the book structure',
      'Building the outline',
      'Planning chapters',
    ];
    const planningStep = Math.min(completedPlanningSteps + 1, planningStages.length);
    const planningActivity = chapterPlanningComplete ? planningActivities.at(-1) : planningActivities[planningStep - 1];

    const recovery = generationRecoveryPresentation(request?.recoveryState, request?.status);
    const friendlyActivity = recovery.activity ?? this.friendlyActivity(request?.currentStage, request?.status, project.status);
    const metadata = request?.orchestrationMetadata && typeof request.orchestrationMetadata === 'object' ? request.orchestrationMetadata as Record<string, unknown> : {};
    const currentChapterTitle = typeof metadata.currentChapterTitle === 'string' ? metadata.currentChapterTitle : null;
    const writingSubstage = typeof metadata.currentWritingSubstage === 'string' ? metadata.currentWritingSubstage : null;
    const qualityStatus = typeof metadata.qualityStatus === 'string' ? metadata.qualityStatus : null;
    const reviewReady = metadata.reviewReady === true || project.status === BookProjectStatus.REVIEW_READY;
    const failureClassification = request && (request.failureClassification || request.lastError)
      ? inferFailureClassification(request.failureClassification, request.lastError)
      : null;
    const recoveryState = recovery.recoveryState;
    const lastDurableCheckpoint = lastDurableStage ? { stage: lastDurableStage.stage, completedAt: lastDurableStage.completedAt, outputReferenceId: lastDurableStage.outputReferenceId } : null;
    const reviewAttempt = Number(currentChapterRecord?.selfReviewAttemptCount ?? 0);
    const revisionAttempt = Number(currentChapterRecord?.revisionAttemptCount ?? 0);
    const regenerationAttempt = Number(currentChapterRecord?.regenerationAttemptCount ?? 0);
    const currentChapter = currentChapterTitle ?? currentChapterRecord?.title ?? null;
    const lastActivityAt = currentChapterRecord?.updatedAt ?? request?.heartbeatAt ?? request?.updatedAt ?? project.updatedAt;
    const isTestLimited = request?.isTestLimited === true;
    const maxChaptersLimit = isTestLimited ? request?.maxChaptersLimit ?? null : null;
    const retryDecision = request
      ? evaluateGenerationRetry({
          bookStatus: project.status,
          requestStatus: request.status,
          failureClassification,
          lastError: request.lastError,
          currentStage: request.currentStage,
          failedStage: request.failedStage,
          activeExecutionId: request.activeExecutionId,
          activeJobId: request.activeJobId,
          retryExecutionCount: request.retryExecutionCount,
          executionTerminal: request.executionTerminal,
          maxRetryExecutions: this.maxAuthorRetryExecutions(),
          hasDurableCheckpoint: Boolean(lastDurableStage || request.lastDurableCheckpoint),
          hasCompletedPlanning: chapterPlanningComplete,
          hasRecoverableChapterState: Boolean(currentChapterRecord || reviewedChapters),
          structuredRepairAttempts: Number(currentChapterRecord?.structuredRepairAttemptCount ?? 0),
          maxStructuredRepairAttempts: Number(process.env.BOOK_STRUCTURED_REPAIR_MAX_ATTEMPTS ?? 2),
          isDeleted: request.isDeleted,
        })
      : { retryable: false, retryReason: 'Generation request not found.', alreadyActive: false };
    const retryEligible = retryDecision.retryable && !retryDecision.alreadyActive;
    const developmentError = process.env.NODE_ENV === 'production' || !request
      ? null
      : {
          errorCode: this.safeErrorCode(request.lastError),
          errorSummary: request.lastError ? this.safeErrorSummary(request.lastError) : null,
          failedStage: request.failedStage,
          failedChapterTitle: typeof metadata.currentChapterTitle === 'string' ? metadata.currentChapterTitle : null,
          retryCount: request.retryCount ?? 0,
        };

    return {
      bookId: project.id,
      bookTitle: project.title,
      bookStatus: project.status,
      generationRequestStatus: request?.status ?? project.status,
      friendlyActivity,
      qualityStatus,
      reviewReady,
      retryEligible,
      retryable: retryEligible,
      retryReason: retryDecision.retryReason,
      developmentError,
      safeStatus: {
        bookId: project.id,
        bookTitle: project.title,
        bookStatus: project.status,
        generationRequestStatus: request?.status ?? project.status,
        progress: request?.progress ?? project.progress,
        friendlyActivity,
        currentActivity: friendlyActivity,
        currentChapterTitle,
        writingSubstage,
        currentChapter,
        providerRetryCount: request?.providerRetryCount ?? request?.retryCount ?? 0,
        reviewAttempt,
        revisionAttempt,
        regenerationAttempt,
        recoveryState,
        lastActivityAt,
        lastDurableCheckpoint,
        failureClassification,
        isTestLimited,
        maxChaptersLimit,
        qualityStatus,
        reviewReady,
        totalChapters: request?.totalChapters ?? 0,
        completedChapters: reviewedChapters,
        completedPlanningSteps,
        totalPlanningSteps: planningStages.length,
        planningStep,
        planningActivity,
        chapterPlanningComplete,
        startedAt: request?.startedAt ?? null,
        updatedAt: request?.updatedAt ?? project.updatedAt,
        retryEligible,
        retryable: retryEligible,
        retryReason: retryDecision.retryReason,
        nextRetryAt: request?.nextRetryAt ?? null,
      },
      book: project,
      generationRequest: request
        ? {
            id: String(request._id),
            projectId,
            status: request.status,
            workflowVersion: request.workflowVersion,
            generationStrategy: request.generationStrategy,
            currentStage: friendlyActivity,
            progress: request.progress,
            totalChapters: request.totalChapters,
            completedChapters: reviewedChapters,
            isTestLimited,
            maxChaptersLimit,
            retryCount: request.retryCount,
            retryExecutionCount: request.retryExecutionCount ?? 0,
            executionTerminal: request.executionTerminal ?? false,
            retryable: retryEligible,
            retryReason: retryDecision.retryReason,
            lastError: this.safeGenerationError(request),
            failedStage: process.env.NODE_ENV === 'production' ? null : request.failedStage,
            startedAt: request.startedAt,
            updatedAt: request.updatedAt,
            nextRetryAt: request.nextRetryAt ?? null,
            completedAt: request.completedAt,
            createdAt: request.createdAt,
          }
        : null,
      status: request?.status ?? project.status,
      currentStage: friendlyActivity,
      progress: request?.progress ?? project.progress,
      totalChapters: request?.totalChapters ?? 0,
      completedChapters: reviewedChapters,
      completedPlanningSteps,
      totalPlanningSteps: planningStages.length,
      planningStep,
      planningActivity,
      chapterPlanningComplete,
      retryCount: request?.retryCount ?? 0,
      retryExecutionCount: request?.retryExecutionCount ?? 0,
      currentActivity: friendlyActivity,
      currentChapterTitle,
      writingSubstage,
      currentChapter,
      providerRetryCount: request?.providerRetryCount ?? request?.retryCount ?? 0,
      reviewAttempt,
      revisionAttempt,
      regenerationAttempt,
      recoveryState,
      lastActivityAt,
      lastDurableCheckpoint,
      failureClassification,
      isTestLimited,
      maxChaptersLimit,
      nextRetryAt: request?.nextRetryAt ?? null,
      lastError: request ? this.safeGenerationError(request) : null,
      failedStage: process.env.NODE_ENV === 'production' ? null : request?.failedStage ?? null,
      startedAt: request?.startedAt ?? null,
      updatedAt: request?.updatedAt ?? project.updatedAt,
      completedAt: request?.completedAt ?? null,
    };
  }

  async retryGeneration(projectId: string, user: User) {
    const project = await this.findOne(projectId, user);
    const request = await this.generationRequestModel.findOne({ projectId: new Types.ObjectId(projectId) }).sort({ createdAt: -1 });
    if (!request) throw new NotFoundException('Generation request not found');

    const generationRequestId = request._id as Types.ObjectId;
    const [completedChapters, lastDurableStage, chapterPlanningStage, currentChapterRecord] = await Promise.all([
      this.generatedChapterModel.countDocuments({
        generationRequestId,
        generationStatus: ChapterGenerationStatus.REVIEWED,
        reviewStatus: ChapterReviewStatus.PASSED,
        isDeleted: { $ne: true },
      }).exec(),
      this.generationStageModel.findOne({ generationRequestId, status: BookGenerationStageStatus.COMPLETED }).sort({ sequence: -1, completedAt: -1 }).lean(),
      this.generationStageModel.findOne({ generationRequestId, stage: GenerationRequestStage.CHAPTER_PLANNING, status: BookGenerationStageStatus.COMPLETED }).lean(),
      this.generatedChapterModel.findOne({ generationRequestId, isDeleted: { $ne: true } }).sort({ updatedAt: -1 }).lean(),
    ]);
    const retryDecision = evaluateGenerationRetry({
      bookStatus: project.status,
      requestStatus: request.status,
      failureClassification: request.failureClassification,
      lastError: request.lastError,
      currentStage: request.currentStage,
      failedStage: request.failedStage,
      activeExecutionId: request.activeExecutionId,
      activeJobId: request.activeJobId,
      retryExecutionCount: request.retryExecutionCount,
      executionTerminal: request.executionTerminal,
      maxRetryExecutions: this.maxAuthorRetryExecutions(),
      hasDurableCheckpoint: Boolean(lastDurableStage || request.lastDurableCheckpoint),
      hasCompletedPlanning: Boolean(chapterPlanningStage),
      hasRecoverableChapterState: Boolean(currentChapterRecord || completedChapters),
      structuredRepairAttempts: Number(currentChapterRecord?.structuredRepairAttemptCount ?? 0),
      maxStructuredRepairAttempts: Number(process.env.BOOK_STRUCTURED_REPAIR_MAX_ATTEMPTS ?? 2),
      isDeleted: request.isDeleted,
    });
    if (retryDecision.alreadyActive) return this.activeRetryResponse(project.id, request, completedChapters);
    if (!retryDecision.retryable) throw new ConflictException(retryDecision.retryReason);

    const totalChapters = retryChapterTotal({
      totalChapters: request.totalChapters,
      completedChapters,
      isTestLimited: request.isTestLimited,
      maxChaptersLimit: request.maxChaptersLimit,
    });
    const resumedFrom = this.retryStage(request, completedChapters, totalChapters);
    const progress = Math.max(request.progress ?? project.progress ?? 0, completedChapters && totalChapters ? Math.round(55 + (completedChapters / totalChapters) * 30) : 0);
    const queuedAt = new Date();
    const retryExecutionCount = Number(request.retryExecutionCount ?? 0) + 1;
    const claimId = `retry-claim:${randomUUID()}`;
    const priorFailure = {
      classification: inferFailureClassification(request.failureClassification, request.lastError),
      error: request.lastError,
      failedStage: request.failedStage,
      executionTerminal: request.executionTerminal ?? true,
      retryCount: request.retryCount ?? 0,
      occurredAt: request.updatedAt ?? queuedAt,
    };
    const retryCountMatch = request.retryExecutionCount
      ? { retryExecutionCount: request.retryExecutionCount }
      : { $or: [{ retryExecutionCount: 0 }, { retryExecutionCount: { $exists: false } }] };
    const claim = await this.generationRequestModel.updateOne(
      {
        _id: generationRequestId,
        activeExecutionId: null,
        activeJobId: null,
        status: request.status,
        ...retryCountMatch,
      },
      {
        $set: {
          status: GenerationRequestStatus.QUEUED,
          currentStage: resumedFrom,
          progress,
          totalChapters,
          completedChapters,
          activeExecutionId: claimId,
          activeJobId: claimId,
          recoveryState: 'RETRY_QUEUED',
          executionTerminal: false,
          generationRetryable: false,
          failureClassification: null,
          failedStage: null,
          lastError: null,
          nextRetryAt: null,
          heartbeatAt: queuedAt,
          retryCount: 0,
          retryExecutionCount,
        },
        $push: { errorHistory: priorFailure },
      },
    ).exec();
    if (claim.modifiedCount !== 1) {
      const active = await this.generationRequestModel.findById(generationRequestId);
      if (active && (active.activeExecutionId || active.activeJobId || [GenerationRequestStatus.QUEUED, GenerationRequestStatus.RUNNING].includes(active.status))) {
        return this.activeRetryResponse(project.id, active, completedChapters);
      }
      throw new ConflictException('Generation retry state changed; refresh and try again.');
    }

    let execution: Awaited<ReturnType<BackgroundJobService['trigger']>>;
    try {
      await this.generationStageModel.updateMany(
        {
          generationRequestId,
          status: { $in: [BookGenerationStageStatus.FAILED_FINAL, BookGenerationStageStatus.FAILED_RETRYABLE, BookGenerationStageStatus.RETRY_PENDING, BookGenerationStageStatus.FAILED] },
        },
        { $set: { status: BookGenerationStageStatus.RETRY_PENDING, nextRetryAt: queuedAt, heartbeatAt: queuedAt } },
      ).exec();
      execution = await this.backgroundJobs.trigger(
        {
          jobKey: this.retryJobKey(resumedFrom),
          payload: { bookId: project.id, generationRequestId: String(generationRequestId) },
          projectId: project.id,
          providerKey: 'openai',
          entityType: 'book-generation-retry',
          entityId: String(generationRequestId),
          idempotencyKey: `book-generation-resume:${generationRequestId}:${retryExecutionCount}`,
        },
        user.id,
      );
      await this.generationRequestModel.updateOne(
        { _id: generationRequestId, activeExecutionId: claimId, activeJobId: claimId },
        {
          $set: {
            activeExecutionId: execution?.executionId ?? claimId,
            activeJobId: execution?.executionId ?? claimId,
            orchestrationMetadata: {
              ...(request.orchestrationMetadata ?? {}),
              currentActivity: 'Resuming your book from the last completed step',
              retryQueuedAt: queuedAt.toISOString(),
              retryExecutionId: execution?.executionId ?? null,
              resumedFrom,
            },
          },
        },
      ).exec();
    } catch (error) {
      await this.generationRequestModel.updateOne(
        { _id: generationRequestId, activeExecutionId: claimId },
        { $set: { status: request.status, activeExecutionId: null, activeJobId: null, recoveryState: request.recoveryState, executionTerminal: request.executionTerminal, generationRetryable: true, failureClassification: priorFailure.classification, failedStage: request.failedStage, lastError: request.lastError } },
      ).exec();
      throw error;
    }
    await this.repository.update(
      project.id,
      { status: BookProjectStatus.GENERATING, currentStage: this.bookStageForRetry(resumedFrom), progress } as UpdateBookProjectDto,
      new Types.ObjectId(user.id),
    );

    return {
      bookId: project.id,
      generationRequestId: String(generationRequestId),
      status: GenerationRequestStatus.QUEUED,
      progress,
      totalChapters,
      completedChapters,
      resumedFrom,
      queuedAt,
      retryExecutionCount,
      retryable: false,
    };
  }

  private friendlyActivity(stage?: GenerationRequestStage | string, status?: GenerationRequestStatus | string, bookStatus?: BookProjectStatus): string {
    if (status === GenerationRequestStatus.CANCELLED) return 'Generation was cancelled';
    if (status === GenerationRequestStatus.DEAD_LETTERED || bookStatus === BookProjectStatus.GENERATION_FAILED) return 'Generation could not be completed';
    if (status === GenerationRequestStatus.RETRY_PENDING) return 'Temporary connection issue. Your completed work is safe. We will retry automatically.';
    if (stage === GenerationRequestStage.RESEARCH || stage === GenerationRequestStage.KNOWLEDGE_SYNTHESIS || stage === GenerationRequestStage.KNOWLEDGE) return 'Researching your book';
    if ([GenerationRequestStage.BOOK_STRATEGY, GenerationRequestStage.BOOK_BLUEPRINT, GenerationRequestStage.BLUEPRINT, GenerationRequestStage.OUTLINE, GenerationRequestStage.CHAPTER_PLANNING].includes(stage as GenerationRequestStage)) return 'Planning your book';
    if (stage === GenerationRequestStage.WRITING_READY || stage === GenerationRequestStage.WRITING) return 'Writing your book';
    if (stage === GenerationRequestStage.WRITING_COMPLETED) return 'Preparing your book for review';
    if (stage === GenerationRequestStage.MANUSCRIPT_ASSEMBLY) return 'Preparing your manuscript';
    if (stage === GenerationRequestStage.CONSISTENCY_REVIEW || stage === GenerationRequestStage.DUPLICATION_REVIEW) return 'Reviewing your complete book';
    if (stage === GenerationRequestStage.FACTUAL_CONFIDENCE_REVIEW) return 'Checking content quality';
    if (stage === GenerationRequestStage.FRONT_MATTER_GENERATION || stage === GenerationRequestStage.BACK_MATTER_GENERATION) return 'Completing your book';
    if (stage === GenerationRequestStage.LANGUAGE_AND_STYLE_PASS) return 'Polishing your writing';
    if (stage === GenerationRequestStage.FINAL_QUALITY_EVALUATION) return 'Performing final quality checks';
    if (stage === GenerationRequestStage.REVIEW_READY) return 'Your book is ready for review';
    return 'Preparing AI generation';
  }

  private maxAuthorRetryExecutions(): number {
    const configured = Number(process.env.BOOK_AUTHOR_GENERATION_MAX_RETRIES ?? 6);
    return Number.isInteger(configured) && configured > 0 ? configured : 6;
  }

  private activeRetryResponse(projectId: string, request: GenerationRequest, completedChapters: number) {
    return {
      bookId: projectId,
      generationRequestId: String(request._id),
      status: request.status,
      progress: request.progress,
      totalChapters: request.totalChapters,
      completedChapters,
      resumedFrom: request.currentStage,
      queuedAt: request.heartbeatAt ?? request.updatedAt,
      retryExecutionCount: request.retryExecutionCount ?? 0,
      retryable: false,
      alreadyActive: true,
      executionId: request.activeExecutionId ?? request.activeJobId,
    };
  }

  private retryStage(request: GenerationRequest, completedChapters: number, totalChapters: number): GenerationRequestStage {
    if (totalChapters > 0 && completedChapters < totalChapters) return GenerationRequestStage.WRITING;
    if ([GenerationRequestStage.FINALIZING, GenerationRequestStage.MANUSCRIPT_ASSEMBLY, GenerationRequestStage.CONSISTENCY_REVIEW, GenerationRequestStage.DUPLICATION_REVIEW, GenerationRequestStage.FACTUAL_CONFIDENCE_REVIEW, GenerationRequestStage.FRONT_MATTER_GENERATION, GenerationRequestStage.BACK_MATTER_GENERATION, GenerationRequestStage.LANGUAGE_AND_STYLE_PASS, GenerationRequestStage.FINAL_QUALITY_EVALUATION, GenerationRequestStage.REVIEW_READY].includes(request.currentStage)) return GenerationRequestStage.FINALIZING;
    if ([GenerationRequestStage.WRITING_READY, GenerationRequestStage.WRITING, GenerationRequestStage.WRITING_COMPLETED].includes(request.currentStage)) return GenerationRequestStage.WRITING;
    return request.currentStage ?? GenerationRequestStage.RESEARCH;
  }

  private retryJobKey(stage: GenerationRequestStage): string {
    if (stage === GenerationRequestStage.WRITING || stage === GenerationRequestStage.WRITING_READY || stage === GenerationRequestStage.WRITING_COMPLETED) return 'book.chapter_generation.write';
    if (stage === GenerationRequestStage.FINALIZING || stage === GenerationRequestStage.REVIEW_READY) return 'book.finalization.review_ready';
    return 'book.research_blueprint.plan';
  }

  private bookStageForRetry(stage: GenerationRequestStage): BookProjectStage {
    if (stage === GenerationRequestStage.WRITING || stage === GenerationRequestStage.WRITING_READY || stage === GenerationRequestStage.WRITING_COMPLETED) return BookProjectStage.WRITING;
    if (stage === GenerationRequestStage.FINALIZING || stage === GenerationRequestStage.REVIEW_READY) return BookProjectStage.FINALIZING;
    return BookProjectStage.RESEARCH;
  }

  private safeGenerationError(request: { status: GenerationRequestStatus | string; lastError?: string | null }): string | null {
    if (![GenerationRequestStatus.DEAD_LETTERED, GenerationRequestStatus.RETRY_PENDING, GenerationRequestStatus.FAILED_RECOVERABLE, GenerationRequestStatus.FAILED_NON_RECOVERABLE].includes(request.status as GenerationRequestStatus)) return null;
    return process.env.NODE_ENV === 'production' ? 'Book generation could not be completed.' : this.safeErrorSummary(request.lastError);
  }

  private safeErrorSummary(error?: string | null): string | null {
    if (!error) return null;
    return error.replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer [redacted]').replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]').slice(0, 300);
  }

  private safeErrorCode(error?: string | null): string | null {
    if (!error) return null;
    const upper = error.toUpperCase();
    for (const code of ['STRUCTURED_CHAPTER_VALIDATION_FAILED', 'STRUCTURED_REPAIR_LOOP_DETECTED', 'CHAPTER_STATE_TRANSITION_ERROR', 'CHAPTER_REVIEW_LOOP_DETECTED', 'CHAPTER_REVIEW_MALFORMED_RESPONSE', 'CHAPTER_QUALITY_THRESHOLD_NOT_MET', 'CHAPTER_REVIEW_RETRY_LIMIT_EXHAUSTED', 'PROVIDER_TIMEOUT', 'PROVIDER_NETWORK_TRANSIENT', 'PROVIDER_QUOTA_EXCEEDED', 'PROVIDER_RATE_LIMITED', 'PROVIDER_REQUEST_FAILED', 'WRITING_STAGE_TIMEOUT', 'FINALIZATION_STAGE_TIMEOUT', 'JOB_LOCK_LOST', 'JOB_STALLED', 'VALIDATION_FAILED', 'USER_CANCELLED']) {
      if (upper.includes(code)) return code;
    }
    if (upper.includes('LOCK')) return 'JOB_LOCK_LOST';
    if (upper.includes('TIMEOUT')) return 'PROVIDER_TIMEOUT';
    if (upper.includes('VALIDATION') || upper.includes('MALFORMED')) return 'VALIDATION_FAILED';
    return 'GENERATION_FAILED';
  }

  async findAll(
    query: BookProjectQueryDto,
    user?: User,
  ): Promise<PaginatedBookProjectResponseDto> {
    const scopedQuery = this.scopeQueryToUser(query, user);
    const result = await this.repository.paginate(scopedQuery);

    return {
      data: result.data.map((project) => this.mapper.toResponse(project)),
      meta: result.meta,
    };
  }

  async findOne(id: string, user?: User): Promise<BookProjectResponseDto> {
    const project = await this.repository.findById(id);

    if (!project || !this.canAccessProject(project.ownerId?.toString(), user)) {
      throw new NotFoundException(`Book project with ID "${id}" not found`);
    }

    return this.mapper.toResponse(project);
  }

  async findByProjectCode(projectCode: string, user?: User): Promise<BookProjectResponseDto> {
    const project = await this.repository.findByProjectCode(projectCode);

    if (!project || !this.canAccessProject(project.ownerId?.toString(), user)) {
      throw new NotFoundException(
        `Book project with code "${projectCode}" not found`,
      );
    }

    return this.mapper.toResponse(project);
  }

  async update(
    id: string,
    dto: UpdateBookProjectDto,
    user: User,
  ): Promise<BookProjectResponseDto> {
    const existing = await this.repository.findById(id);

    if (!existing || !this.canAccessProject(existing.ownerId?.toString(), user)) {
      throw new NotFoundException(`Book project with ID "${id}" not found`);
    }

    const sanitizedDto = this.isAdmin(user)
      ? dto
      : { ...dto, ownerId: undefined };

    const categoryId = sanitizedDto.categoryId ?? existing.categoryId.toString();
    const subCategoryId =
      sanitizedDto.subCategoryId ??
      (existing.subCategoryId ? existing.subCategoryId.toString() : undefined);

    if (sanitizedDto.categoryId || sanitizedDto.subCategoryId !== undefined) {
      const references = await this.validator.validateReferences(
        categoryId,
        subCategoryId,
      );

      if (!references.valid) {
        throw new BadRequestException(references.errors);
      }
    }

    if (sanitizedDto.metadata) {
      const metadata = this.validator.validateMetadata(sanitizedDto.metadata);

      if (!metadata.valid) {
        throw new BadRequestException(metadata.errors);
      }
    }

    const project = await this.repository.update(
      id,
      sanitizedDto,
      new Types.ObjectId(user.id),
    );

    if (!project) {
      throw new NotFoundException(`Book project with ID "${id}" not found`);
    }

    return this.mapper.toResponse(project);
  }

  async remove(id: string, userId: string): Promise<void> {
    const deleted = await this.repository.softDelete(
      id,
      new Types.ObjectId(userId),
    );

    if (!deleted) {
      throw new NotFoundException(`Book project with ID "${id}" not found`);
    }
  }

  async restore(id: string): Promise<BookProjectResponseDto> {
    const project = await this.repository.restore(id);

    if (!project) {
      throw new NotFoundException(
        `Book project with ID "${id}" not found or cannot be restored`,
      );
    }

    return this.mapper.toResponse(project);
  }

  async count(query?: BookProjectQueryDto): Promise<number> {
    return this.repository.count(query);
  }

  private scopeQueryToUser(query: BookProjectQueryDto, user?: User): BookProjectQueryDto {
    if (!user || this.isAdmin(user)) {
      return query;
    }

    return {
      ...query,
      ownerId: user.id,
    };
  }

  private canAccessProject(ownerId?: string, user?: User): boolean {
    if (!user) {
      return true;
    }

    return this.isAdmin(user) || ownerId === user.id;
  }

  private isAdmin(user: User): boolean {
    return user.roles?.includes(UserRole.ADMIN) ?? false;
  }

  private async generateUniqueProjectCode(): Promise<string> {
    for (
      let attempt = 0;
      attempt < this.factory.getMaximumCodeGenerationAttempts();
      attempt += 1
    ) {
      const projectCode = this.factory.createProjectCode();
      const exists = await this.repository.existsByProjectCode(projectCode);

      if (!exists) {
        return projectCode;
      }
    }

    throw new ConflictException('Unable to generate a unique project code');
  }
}
