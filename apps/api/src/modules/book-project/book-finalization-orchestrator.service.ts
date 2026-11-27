import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { persistenceErrorMessage, withMongoPersistenceRetry } from '../../core/platform/mongodb-persistence-retry';
import { aiWritingConfig } from '../ai-writing/config/ai-writing.config';
import { BookFinalizationAiProvider } from './book-finalization-ai.provider';
import { BookFinalizationPromptBuilder } from './book-finalization-prompt.builder';
import { BookFinalizationRepository } from './book-finalization.repository';
import { bookGenerationReliabilityConfig, classifyBookGenerationError, nextGenerationRetryAt } from './config/book-generation-reliability.config';
import { bookFinalizationConfig } from './config/book-finalization.config';
import { testLimitedCompletionMetadata } from './config/book-generation-chapter-limit.config';
import { BookProject, BookProjectStage, BookProjectStatus } from './entities/book-project.entity';
import { GenerationRequest, GenerationRequestStage, GenerationRequestStatus } from './entities/generation-request.entity';

interface FinalizationRunInput {
  bookId: string;
  generationRequestId: string;
  executionId: string;
  checkpointData?: Record<string, unknown>;
  cancellationRequested: () => Promise<boolean>;
  checkpoint: (data: Record<string, unknown>, progress?: number) => Promise<void>;
}

const REVIEW_STAGES = [
  GenerationRequestStage.CONSISTENCY_REVIEW,
  GenerationRequestStage.DUPLICATION_REVIEW,
  GenerationRequestStage.FACTUAL_CONFIDENCE_REVIEW,
];

const FINALIZATION_STAGES = [
  GenerationRequestStage.WRITING_COMPLETED,
  GenerationRequestStage.FINALIZING,
  GenerationRequestStage.MANUSCRIPT_ASSEMBLY,
  ...REVIEW_STAGES,
  GenerationRequestStage.FRONT_MATTER_GENERATION,
  GenerationRequestStage.BACK_MATTER_GENERATION,
  GenerationRequestStage.LANGUAGE_AND_STYLE_PASS,
  GenerationRequestStage.FINAL_QUALITY_EVALUATION,
  GenerationRequestStage.REVIEW_READY,
];

@Injectable()
export class BookFinalizationOrchestrator {
  private readonly logger = new Logger(BookFinalizationOrchestrator.name);

  constructor(
    @InjectModel(BookProject.name) private readonly books: Model<BookProject>,
    @InjectModel(GenerationRequest.name) private readonly requests: Model<GenerationRequest>,
    private readonly repository: BookFinalizationRepository,
    private readonly ai: BookFinalizationAiProvider,
    private readonly prompts: BookFinalizationPromptBuilder,
  ) {}

  async run(input: FinalizationRunInput): Promise<Record<string, unknown>> {
    const request = await this.requests.findOne({ _id: new Types.ObjectId(input.generationRequestId), projectId: new Types.ObjectId(input.bookId) });
    const book = await this.books.findById(input.bookId);
    if (!request || !book) throw new ServiceUnavailableException('Generation request not found');
    if (!FINALIZATION_STAGES.includes(request.currentStage)) {
      throw new ServiceUnavailableException('Book is not ready for finalization');
    }
    if (request.completedChapters !== request.totalChapters || request.totalChapters <= 0) throw new ServiceUnavailableException('Chapter generation is incomplete');
    if (request.activeJobId && request.activeJobId !== input.executionId && this.isActive(request.status)) {
      throw new ConflictException('Finalization job is already active for this book');
    }

    await this.markRunning(request, input.executionId);
    const bookId = request.projectId;
    const generationRequestId = request._id as Types.ObjectId;

    try {
      const testLimit = request.isTestLimited ? request.maxChaptersLimit : null;
      const inputs = await this.repository.loadFinalizationInputs(generationRequestId, testLimit);
      const assembly = await this.assemble(bookId, generationRequestId, inputs, input, request.isTestLimited, request.maxChaptersLimit, request.plannedTotalChapters);
      const findings: string[] = [];
      const attempt = (request.retryCount ?? 0) + 1;

      for (const stage of REVIEW_STAGES) {
        if (await this.cancelIfRequested(request.id, input.cancellationRequested)) return { status: GenerationRequestStatus.CANCELLED };
        await this.updateStage(request, stage, input);
        const stageKey = stage.toLowerCase();
        const hasFindings = await this.repository.hasArtifacts('findings', generationRequestId, stageKey);
        const hasRevisions = await this.repository.hasArtifacts('revisions', generationRequestId, `${stageKey}-revision`);
        if (hasFindings && hasRevisions) continue;
        const result = await this.executeProviderStage(stage, attempt, this.prompts.build(stage, { assembly: assembly.data, strategy: inputs.strategy.data, blueprint: inputs.blueprint.data, references: inputs.references.map((ref) => ref.data) }), { bookId: String(bookId), generationRequestId: String(generationRequestId) });
        const savedFindings = await this.repository.saveFindings(bookId, generationRequestId, stage.toLowerCase(), this.array(result.findings));
        findings.push(...savedFindings.map((finding) => String(finding._id)));
        await this.repository.saveRevisions(bookId, generationRequestId, stage.toLowerCase(), this.array(result.corrections), this.ai.providerKey(), this.ai.model());
      }

      await this.generateMatter(bookId, generationRequestId, inputs, assembly, input, attempt);
      await this.languagePass(bookId, generationRequestId, assembly, findings, input, attempt);
      const quality = await this.evaluateQuality(bookId, generationRequestId, inputs, assembly, findings, input, attempt);
      const qualityData = quality.data as Record<string, unknown>;
      if (!['PASS', 'PASS_WITH_WARNINGS'].includes(String(qualityData.qualityStatus))) {
        throw new ServiceUnavailableException('Final quality evaluation did not pass');
      }
      const completionMetadata = testLimitedCompletionMetadata(request.isTestLimited);

      const manuscript = await this.step('persist manuscript version', input, async () => this.repository.saveManuscriptVersion(bookId, generationRequestId, {
        bookId: String(bookId),
        generationRequestId: String(generationRequestId),
        planningVersion: 1,
        chapterVersions: inputs.chapters.map((chapter) => ({ chapterKey: chapter.chapterKey, version: chapter.version })),
        frontMatterVersion: 1,
        backMatterVersion: 1,
        qualityEvaluationVersion: 1,
        manuscriptVersion: 1,
        status: 'REVIEW_READY',
        isTestLimited: request.isTestLimited,
        maxChaptersLimit: request.maxChaptersLimit,
        plannedTotalChapters: request.plannedTotalChapters,
        ...completionMetadata,
        qualityEvaluationId: String(quality._id),
        createdAt: new Date().toISOString(),
        finalizedAt: new Date().toISOString(),
      }));

      await this.step('update generation request completed', input, async () => {
        const result = await this.requests.updateOne(
          { _id: request._id },
          {
            $set: {
              status: GenerationRequestStatus.COMPLETED,
              currentStage: GenerationRequestStage.REVIEW_READY,
              progress: 100,
              completedAt: new Date(),
              activeJobId: null,
              activeExecutionId: null,
              failedStage: null,
              lastError: null,
              orchestrationMetadata: { ...request.orchestrationMetadata, qualityStatus: qualityData.qualityStatus, reviewReady: true, isTestLimited: request.isTestLimited, maxChaptersLimit: request.maxChaptersLimit, ...completionMetadata },
            },
          },
        ).exec();
        if (result.matchedCount !== 1) throw new ServiceUnavailableException(`Generation request completion update failed: matchedCount=${result.matchedCount}`);
        return result;
      });
      await this.step('update book review ready', input, async () => {
        const result = await this.books.updateOne(
          { _id: bookId },
          { $set: { status: BookProjectStatus.REVIEW_READY, currentStage: request.isTestLimited ? BookProjectStage.QUALITY_REVIEW : BookProjectStage.PRODUCTION_READY, progress: 100, activeManuscriptVersion: 1, reviewReadyAt: new Date(), metadata: { ...book.metadata, activeManuscriptVersionId: String(manuscript._id), isTestLimited: request.isTestLimited, maxChaptersLimit: request.maxChaptersLimit, ...completionMetadata } } },
        ).exec();
        if (result.matchedCount !== 1) throw new ServiceUnavailableException(`Book review-ready update failed: matchedCount=${result.matchedCount}`);
        return result;
      });
      await this.step('publish completion checkpoint', input, () => input.checkpoint(
        { currentStage: GenerationRequestStage.REVIEW_READY, status: GenerationRequestStatus.COMPLETED, bookStatus: BookProjectStatus.REVIEW_READY, manuscriptVersionId: String(manuscript._id), reviewReady: true, isTestLimited: request.isTestLimited, maxChaptersLimit: request.maxChaptersLimit, ...completionMetadata },
        100,
      ));
      await this.step('verify completion persistence', input, async () => {
        const [completedRequest, reviewReadyBook] = await Promise.all([
          this.requests.findById(request._id).lean(),
          this.books.findById(bookId).lean(),
        ]);
        if (
          completedRequest?.status !== GenerationRequestStatus.COMPLETED
          || completedRequest.currentStage !== GenerationRequestStage.REVIEW_READY
          || completedRequest.progress !== 100
          || reviewReadyBook?.status !== BookProjectStatus.REVIEW_READY
          || reviewReadyBook.progress !== 100
        ) {
          throw new ServiceUnavailableException(
            `Completion persistence verification failed: requestStatus=${completedRequest?.status ?? 'missing'} requestStage=${completedRequest?.currentStage ?? 'missing'} requestProgress=${completedRequest?.progress ?? 'missing'} bookStatus=${reviewReadyBook?.status ?? 'missing'} bookProgress=${reviewReadyBook?.progress ?? 'missing'}`,
          );
        }
        return { requestId: String(completedRequest._id), bookId: String(reviewReadyBook._id) };
      });

      return { status: GenerationRequestStatus.COMPLETED, currentStage: GenerationRequestStage.REVIEW_READY, progress: 100, qualityStatus: qualityData.qualityStatus, reviewReady: true, isTestLimited: request.isTestLimited, maxChaptersLimit: request.maxChaptersLimit, ...completionMetadata };
    } catch (error) {
      const latest = await this.persistFailure('requests.findById', error, input, request.currentStage, () => this.requests.findById(request._id).lean().exec());
      if (latest?.status === GenerationRequestStatus.CANCELLED) throw error;
      this.logger.error(`BOOK-005 final orchestration FAIL executionId=${input.executionId} bookId=${input.bookId} generationRequestId=${input.generationRequestId} stage=${latest?.currentStage ?? request.currentStage} error=${error instanceof Error ? error.message : 'Unknown error'}`, error instanceof Error ? error.stack : undefined);
      await this.persistFailure('markFailure', error, input, latest?.currentStage ?? request.currentStage, () => this.markFailure(request, error));
      throw error;
    }
  }

  private async assemble(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, inputs: Record<string, any>, input: FinalizationRunInput, isTestLimited: boolean, maxChaptersLimit: number | null, plannedTotalChapters: number) {
    const existing = await this.repository.completedArtifact('assembly', generationRequestId, 'manuscript-assembly');
    if (existing) return existing;
    await this.updateStageByIds(generationRequestId, bookId, GenerationRequestStage.MANUSCRIPT_ASSEMBLY, input);
    return this.repository.saveAssembly(bookId, generationRequestId, {
      strategyId: String(inputs.strategy._id),
      blueprintId: String(inputs.blueprint._id),
      outlineId: String(inputs.outline._id),
      chapterPlanIds: inputs.chapterPlans.map((plan: Record<string, unknown>) => String(plan._id)),
      chapterIds: inputs.chapters.map((chapter: Record<string, unknown>) => String(chapter._id)),
      chapterOrder: inputs.chapters.map((chapter: Record<string, unknown>) => ({ chapterKey: chapter.chapterKey, chapterNumber: chapter.chapterNumber, title: chapter.title })),
      assembledAt: new Date().toISOString(),
      status: 'ASSEMBLED',
      isTestLimited,
      maxChaptersLimit,
      plannedTotalChapters,
      ...testLimitedCompletionMetadata(isTestLimited),
    });
  }

  private async generateMatter(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, inputs: Record<string, any>, assembly: Record<string, any>, input: FinalizationRunInput, attempt: number) {
    await this.updateStageByIds(generationRequestId, bookId, GenerationRequestStage.FRONT_MATTER_GENERATION, input);
    const hasFrontMatter = await this.repository.hasArtifacts('frontMatter', generationRequestId, '');
    if (!hasFrontMatter) {
      const frontInput = { assembly: assembly.data, blueprint: inputs.blueprint.data, strategy: inputs.strategy.data };
      this.logMatterInputDiagnostic(GenerationRequestStage.FRONT_MATTER_GENERATION, generationRequestId, frontInput);
      const front = await this.executeProviderStage(GenerationRequestStage.FRONT_MATTER_GENERATION, attempt, this.prompts.build(GenerationRequestStage.FRONT_MATTER_GENERATION, frontInput), { bookId: String(bookId), generationRequestId: String(generationRequestId) });
      await this.repository.saveFrontMatter(bookId, generationRequestId, this.array(front.items));
    }

    await this.updateStageByIds(generationRequestId, bookId, GenerationRequestStage.BACK_MATTER_GENERATION, input);
    const hasBackMatter = await this.repository.hasArtifacts('backMatter', generationRequestId, '');
    const hasGlossary = await this.repository.hasArtifacts('glossary', generationRequestId, '');
    if (!hasBackMatter || !hasGlossary) {
      const backInput = { assembly: assembly.data, blueprint: inputs.blueprint.data, references: inputs.references.map((ref: Record<string, unknown>) => ref.data), knowledgeBase: inputs.knowledgeBase.data };
      this.logMatterInputDiagnostic(GenerationRequestStage.BACK_MATTER_GENERATION, generationRequestId, backInput);
      const back = await this.executeProviderStage(GenerationRequestStage.BACK_MATTER_GENERATION, attempt, this.prompts.build(GenerationRequestStage.BACK_MATTER_GENERATION, backInput), { bookId: String(bookId), generationRequestId: String(generationRequestId) });
      await this.repository.saveBackMatter(bookId, generationRequestId, this.array(back.items));
      await this.repository.saveGlossary(bookId, generationRequestId, this.array(back.glossary));
    }
  }

  private async languagePass(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, assembly: Record<string, any>, findings: string[], input: FinalizationRunInput, attempt: number) {
    await this.updateStageByIds(generationRequestId, bookId, GenerationRequestStage.LANGUAGE_AND_STYLE_PASS, input);
    if (await this.repository.hasArtifacts('revisions', generationRequestId, 'language-style')) return;
    const result = await this.executeProviderStage(GenerationRequestStage.LANGUAGE_AND_STYLE_PASS, attempt, this.prompts.build(GenerationRequestStage.LANGUAGE_AND_STYLE_PASS, { assembly: assembly.data, findings }), { bookId: String(bookId), generationRequestId: String(generationRequestId) });
    await this.repository.saveRevisions(bookId, generationRequestId, 'language-style', this.array(result.revisions), this.ai.providerKey(), this.ai.model());
  }

  private async evaluateQuality(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, inputs: Record<string, any>, assembly: Record<string, any>, findings: string[], input: FinalizationRunInput, attempt: number) {
    await this.updateStageByIds(generationRequestId, bookId, GenerationRequestStage.FINAL_QUALITY_EVALUATION, input);
    const existing = await this.repository.completedArtifact('quality', generationRequestId, 'quality-evaluation');
    if (existing) return this.step('persist quality result', input, async () => existing);
    const result = await this.executeProviderStage(GenerationRequestStage.FINAL_QUALITY_EVALUATION, attempt, this.prompts.build(GenerationRequestStage.FINAL_QUALITY_EVALUATION, { assembly: assembly.data, strategy: inputs.strategy.data, findings, weights: bookFinalizationConfig.qualityWeights }), { bookId: String(bookId), generationRequestId: String(generationRequestId) });
    const metrics = result.metrics && typeof result.metrics === 'object' ? result.metrics as Record<string, Record<string, unknown>> : {};
    const totalWeight = Object.values(bookFinalizationConfig.qualityWeights).reduce((sum, weight) => sum + weight, 0);
    const score = Object.entries(bookFinalizationConfig.qualityWeights).reduce((sum, [key, weight]) => sum + Number(metrics[key]?.score ?? 0) * weight, 0) / totalWeight;
    const blockingIssues = this.stringArray(result.blockingIssues);
    const qualityStatus = blockingIssues.length || score < bookFinalizationConfig.minimumQualityScore ? 'FAILED' : score < bookFinalizationConfig.warningQualityScore ? 'PASS_WITH_WARNINGS' : 'PASS';
    return this.step('persist quality result', input, () => this.repository.saveQualityEvaluation(bookId, generationRequestId, {
      metrics: Object.fromEntries(Object.entries(metrics).map(([key, value]) => [key, { ...value, weight: bookFinalizationConfig.qualityWeights[key as keyof typeof bookFinalizationConfig.qualityWeights] ?? 1 }])),
      overallScore: Math.round(score),
      qualityGrade: score >= 95 ? 'A' : score >= 88 ? 'B' : score >= 82 ? 'C' : 'D',
      qualityStatus,
      blockingIssues,
      warnings: this.stringArray(result.warnings),
      providerMetadata: result.providerMetadata,
      evaluatedAt: new Date().toISOString(),
      qualityProfileVersion: bookFinalizationConfig.orchestrationVersion,
    }));
  }

  private async markRunning(request: GenerationRequest, executionId: string) {
    await this.requests.updateOne({ _id: request._id }, { $set: { status: GenerationRequestStatus.RUNNING, currentStage: GenerationRequestStage.FINALIZING, activeJobId: executionId, activeExecutionId: executionId, orchestrationVersion: bookFinalizationConfig.orchestrationVersion, failedStage: null, lastError: null } });
    await this.books.updateOne({ _id: request.projectId }, { $set: { status: BookProjectStatus.GENERATING, currentStage: BookProjectStage.FINALIZING } });
  }

  private async executeProviderStage(stage: GenerationRequestStage, attempt: number, prompt: string, metadata?: { bookId?: string; generationRequestId?: string }) {
    const timeoutMs = Math.max(bookFinalizationConfig.stageTimeoutMs, this.ai.parameters().timeoutMs + 60000);
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      return await Promise.race([
        this.ai.generateJson(prompt, { stage, attempt, bookId: metadata?.bookId, generationRequestId: metadata?.generationRequestId }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new ServiceUnavailableException(`FINALIZATION_STAGE_TIMEOUT stage=${stage} timeoutMs=${timeoutMs} elapsedMs=${Date.now() - startedAt}`));
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async step<T>(name: string, input: FinalizationRunInput, action: () => Promise<T>) {
    const startedAt = Date.now();
    this.logger.log(`BOOK-005 ${name} START executionId=${input.executionId} bookId=${input.bookId} generationRequestId=${input.generationRequestId}`);
    try {
      const result = await action();
      this.logger.log(`BOOK-005 ${name} SUCCESS executionId=${input.executionId} elapsedMs=${Date.now() - startedAt}`);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      const stack = error instanceof Error ? error.stack : undefined;
      this.logger.error(`BOOK-005 ${name} FAIL executionId=${input.executionId} elapsedMs=${Date.now() - startedAt} error=${message}`, stack);
      throw error;
    }
  }

  private async updateStage(request: GenerationRequest, stage: GenerationRequestStage, input: FinalizationRunInput) {
    await this.updateStageByIds(request._id as Types.ObjectId, request.projectId, stage, input);
  }

  private async updateStageByIds(generationRequestId: Types.ObjectId, bookId: Types.ObjectId, stage: GenerationRequestStage, input: FinalizationRunInput) {
    const progress = bookFinalizationConfig.progress[stage as keyof typeof bookFinalizationConfig.progress] ?? 99;
    await this.requests.updateOne({ _id: generationRequestId }, { $set: { currentStage: stage, progress, orchestrationMetadata: { currentActivity: this.activity(stage), qualityStatus: null, reviewReady: false } } });
    await this.books.updateOne({ _id: bookId }, { $set: { currentStage: BookProjectStage.FINALIZING, progress } });
    await input.checkpoint({ currentStage: stage }, progress);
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
    const retryCount = (request.retryCount ?? 0) + 1;
    const maxRetries = Math.max(bookGenerationReliabilityConfig.maxAttempts, Number(process.env.BOOK_FINALIZATION_MAX_RETRIES ?? aiWritingConfig.retry.maxRetries));
    const classified = classifyBookGenerationError(error);
    const terminal = !classified.retryable || retryCount >= maxRetries;
    const nextRetryAt = terminal ? null : nextGenerationRetryAt(retryCount);
    const startedAt = Date.now();
    this.logger.log(`BOOK-005 mark failure START generationRequestId=${String(request._id)} terminal=${terminal}`);
    try {
      await this.requests.updateOne({ _id: request._id }, { $set: { status: terminal ? GenerationRequestStatus.DEAD_LETTERED : GenerationRequestStatus.RETRY_PENDING, retryCount, failedStage: latest?.currentStage ?? request.currentStage, failureClassification: classified.code, executionTerminal: terminal, generationRetryable: classified.generationRetryable, lastError: `${classified.code}: ${classified.summary}`.slice(0, 500), nextRetryAt, heartbeatAt: new Date(), activeJobId: null, activeExecutionId: null } }).exec();
      if (terminal) await this.books.updateOne({ _id: request.projectId }, { $set: { status: BookProjectStatus.GENERATION_FAILED } }).exec();
      this.logger.log(`BOOK-005 mark failure SUCCESS generationRequestId=${String(request._id)} elapsedMs=${Date.now() - startedAt}`);
    } catch (failureError) {
      this.logger.error(`BOOK-005 mark failure FAIL generationRequestId=${String(request._id)} elapsedMs=${Date.now() - startedAt} error=${failureError instanceof Error ? failureError.message : 'Unknown error'}`, failureError instanceof Error ? failureError.stack : undefined);
      throw failureError;
    }
  }

  private isActive(status: GenerationRequestStatus) {
    return [GenerationRequestStatus.QUEUED, GenerationRequestStatus.RUNNING, GenerationRequestStatus.RETRY_PENDING].includes(status);
  }

  private array(value: unknown): Array<Record<string, unknown>> {
    return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item)) : [];
  }

  private stringArray(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  }

  private activity(stage: GenerationRequestStage) {
    if (stage === GenerationRequestStage.MANUSCRIPT_ASSEMBLY) return 'Preparing your manuscript';
    if (stage === GenerationRequestStage.CONSISTENCY_REVIEW || stage === GenerationRequestStage.DUPLICATION_REVIEW) return 'Reviewing your complete book';
    if (stage === GenerationRequestStage.FACTUAL_CONFIDENCE_REVIEW) return 'Checking content quality';
    if (stage === GenerationRequestStage.FRONT_MATTER_GENERATION || stage === GenerationRequestStage.BACK_MATTER_GENERATION) return 'Completing your book';
    if (stage === GenerationRequestStage.LANGUAGE_AND_STYLE_PASS) return 'Polishing your writing';
    if (stage === GenerationRequestStage.FINAL_QUALITY_EVALUATION) return 'Performing final quality checks';
    if (stage === GenerationRequestStage.REVIEW_READY) return 'Your book is ready for review';
    return 'Finalizing your book';
  }

  private logMatterInputDiagnostic(stage: GenerationRequestStage, generationRequestId: Types.ObjectId, input: Record<string, unknown>) {
    const componentBytes = Object.fromEntries(Object.entries(input).map(([key, value]) => [key, Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8')]));
    const references = Array.isArray(input.references) ? input.references : [];
    const serializedReferences = references.map((reference) => JSON.stringify(reference));
    const serialized = JSON.stringify(input);
    const assembly = input.assembly && typeof input.assembly === 'object' ? input.assembly as Record<string, unknown> : {};
    this.logger.warn(JSON.stringify({
      event: 'FINALIZATION_MATTER_INPUT_DIAGNOSTIC', stage, generationRequestId: String(generationRequestId),
      inputBytes: Buffer.byteLength(serialized, 'utf8'), estimatedInputTokens: Math.ceil(serialized.length / 4), componentBytes,
      referenceCount: references.length, duplicateReferenceCount: serializedReferences.length - new Set(serializedReferences).size,
      findingsIncluded: Object.prototype.hasOwnProperty.call(input, 'findings'), revisionsIncluded: Object.prototype.hasOwnProperty.call(input, 'revisions'),
      fullChapterBodiesIncluded: /"(?:body|contentBlocks|markdown)"\s*:/.test(serialized),
      assemblyChapterIdCount: Array.isArray(assembly.chapterIds) ? assembly.chapterIds.length : 0,
    }));
  }

  private async persistFailure<T>(operation: string, originalError: unknown, input: FinalizationRunInput, stage: GenerationRequestStage | string, action: () => Promise<T>): Promise<T | undefined> {
    try {
      return await withMongoPersistenceRetry(
        { operation, executionId: input.executionId, generationRequestId: input.generationRequestId, stage: String(stage) },
        action,
        {
          onRetry: (persistenceError, persistenceAttempt) => this.logger.warn(JSON.stringify({
            level: 'WARN', event: 'GENERATION_FAILURE_PERSISTENCE_RETRY', executionId: input.executionId,
            generationRequestId: input.generationRequestId, stage, operation,
            originalError: persistenceErrorMessage(originalError), persistenceError: persistenceErrorMessage(persistenceError),
            persistenceAttempt, classification: 'DATABASE_TRANSIENT',
          })),
        },
      );
    } catch (persistenceError) {
      this.logger.error(JSON.stringify({
        level: 'CRITICAL', event: 'GENERATION_FAILURE_PERSISTENCE_UNAVAILABLE', executionId: input.executionId,
        generationRequestId: input.generationRequestId, stage, operation,
        originalError: persistenceErrorMessage(originalError), persistenceError: persistenceErrorMessage(persistenceError),
        persistenceAttempt: 3, classification: 'DATABASE_TRANSIENT',
      }));
      return undefined;
    }
  }
}
