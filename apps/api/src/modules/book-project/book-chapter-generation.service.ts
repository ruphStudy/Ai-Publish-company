import { createHash } from 'node:crypto';
import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Types } from 'mongoose';
import { BookWritingAiProvider } from './book-writing-ai.provider';
import { BookWritingPromptBuilder } from './book-writing-prompt.builder';
import { BookWritingRepository } from './book-writing.repository';
import { ChapterReviewDecision, normalizeChapterReview } from './chapter-review-decision';
import { bookWritingConfig } from './config/book-writing.config';
import { PublishingProfileRegistry } from './publishing-profile.registry';
import { ReaderExperiencePlannerService } from './reader-experience-planner.service';
import { StructuredChapterValidationError, StructuredChapterValidator } from './structured-chapter.validator';

interface ChapterGenerationInput {
  bookId: Types.ObjectId;
  generationRequestId: Types.ObjectId;
  chapterPlan: { _id?: unknown; artifactKey?: unknown; data?: unknown };
  chapterPlanId: Types.ObjectId;
  planningContext: Record<string, unknown>;
  previousChapter: Record<string, unknown> | null;
  substage?: (stage: 'GENERATE' | 'SELF_REVIEW' | 'REVISION' | 'REPAIR' | 'PERSIST') => Promise<void>;
}

interface QualityLoopState {
  contentVersion: number;
  selfReviewAttempt: number;
  revisionAttempt: number;
  regenerationAttempt: number;
  repairAttempt: number;
  invalidOutputHashes: Set<string>;
}

@Injectable()
export class BookChapterGenerationService {
  private readonly logger = new Logger(BookChapterGenerationService.name);
  private readonly activeChapters = new Set<string>();

  constructor(
    private readonly repository: BookWritingRepository,
    private readonly ai: BookWritingAiProvider,
    private readonly prompts: BookWritingPromptBuilder,
    private readonly readerExperience: ReaderExperiencePlannerService,
    private readonly profiles: PublishingProfileRegistry,
    private readonly structuredValidator: StructuredChapterValidator,
  ) {}

  async generateReviewedChapter(input: ChapterGenerationInput) {
    const data = this.objectValue(input.chapterPlan.data);
    const chapterKey = String(data.stableChapterKey ?? input.chapterPlan.artifactKey);
    const lockKey = `${String(input.generationRequestId)}:${chapterKey}`;
    if (this.activeChapters.has(lockKey)) throw this.error('CHAPTER_STATE_TRANSITION_ERROR', `Concurrent chapter stage execution detected for ${chapterKey}`);
    this.activeChapters.add(lockKey);
    try { return await this.generateReviewedChapterUnlocked(input, data, chapterKey); }
    finally { this.activeChapters.delete(lockKey); }
  }

  private async generateReviewedChapterUnlocked(input: ChapterGenerationInput, data: Record<string, unknown>, chapterKey: string) {
    const chapterNumber = Number(data.chapterNumber);
    const title = String(data.title ?? `Chapter ${chapterNumber}`);
    if (!chapterKey || !Number.isFinite(chapterNumber) || chapterNumber < 1) throw new ServiceUnavailableException('Invalid chapter plan');

    const persisted = await this.repository.chapterForReview(input.generationRequestId, chapterKey);
    const readerExperiencePlan = this.readerExperience.plan(data, input.planningContext);
    const publishingProfile = this.profiles.get(readerExperiencePlan.publishingProfile);
    await this.repository.saveReaderExperiencePlan(input.chapterPlanId, readerExperiencePlan as unknown as Record<string, unknown>, readerExperiencePlan.publishingProfile);

    const state: QualityLoopState = {
      contentVersion: Math.max(1, Number(persisted?.contentVersion ?? 1)),
      selfReviewAttempt: Math.max(0, Number(persisted?.selfReviewAttemptCount ?? 0)),
      revisionAttempt: Math.max(0, Number(persisted?.revisionAttemptCount ?? 0)),
      regenerationAttempt: Math.max(0, Number(persisted?.regenerationAttemptCount ?? 0)),
      repairAttempt: Math.max(0, Number(persisted?.structuredRepairAttemptCount ?? 0)),
      invalidOutputHashes: new Set<string>(typeof persisted?.lastInvalidStructuredHash === 'string' ? [persisted.lastInvalidStructuredHash] : []),
    };
    const pendingRepair = persisted?.chapterWorkflowStage === 'REPAIR' && Boolean(persisted.pendingStructuredOutput) && typeof persisted.pendingStructuredOutput === 'object';
    let chapter: Record<string, unknown>;
    if (pendingRepair) {
      chapter = await this.executeStructuredRepair(
        persisted.pendingStructuredOutput as Record<string, unknown>, this.arrayValue(persisted.structuredValidationErrors) as Array<Record<string, unknown>>,
        input, chapterKey, chapterNumber, readerExperiencePlan, publishingProfile, state,
      );
      if (persisted.structuredRepairSourceStage === 'REVISION' || state.regenerationAttempt > 0) state.contentVersion += 1;
      chapter = await this.persistNewContent(chapter, input, chapterKey, state);
    } else {
      if (persisted?.chapterWorkflowStage === 'REPAIR_FAILED') {
        throw new StructuredChapterValidationError(this.persistedValidationIssues(persisted.structuredValidationErrors), chapterKey);
      }
      chapter = persisted?.content && Object.keys(persisted.content).length
        ? persisted.content as Record<string, unknown>
        : await this.generateChapter(input, data, chapterKey, chapterNumber, title, readerExperiencePlan, state);
    }

    const reviewedHashes = new Set(this.arrayValue(persisted?.reviewHistory).map((entry) => this.objectValue(entry).contentHash).filter((hash): hash is string => typeof hash === 'string'));
    const pendingDecision = this.persistedDecision(persisted?.reviewDecision);
    if (pendingDecision && persisted?.contentHash === this.contentHash(chapter)) {
      chapter = await this.resumePendingDecision(pendingDecision, chapter, input, data, chapterKey, chapterNumber, title, readerExperiencePlan, publishingProfile, state);
    }

    while (true) {
      await input.substage?.('SELF_REVIEW');
      const contentHash = this.contentHash(chapter);
      if (reviewedHashes.has(contentHash)) throw this.error('CHAPTER_REVIEW_LOOP_DETECTED', 'Identical chapter content was presented for self review more than once');
      if (state.selfReviewAttempt >= bookWritingConfig.maxSelfReviewAttempts) throw this.error('CHAPTER_REVIEW_RETRY_LIMIT_EXHAUSTED', 'Maximum chapter self-review attempts reached');
      reviewedHashes.add(contentHash);
      state.selfReviewAttempt += 1;
      await this.repository.markReviewing(input.generationRequestId, chapterKey, {
        contentHash, contentVersion: state.contentVersion, selfReviewAttemptCount: state.selfReviewAttempt,
        revisionAttemptCount: state.revisionAttempt, regenerationAttemptCount: state.regenerationAttempt,
      });

      let rawReview: Record<string, unknown>;
      try {
        rawReview = await this.ai.generateJson(this.prompts.review({ chapterPlan: data, publishingProfile, readerExperiencePlan, chapter }), {
          stage: `WRITING:${chapterKey}:SELF_REVIEW`, attempt: state.selfReviewAttempt, bookId: String(input.bookId),
          generationRequestId: String(input.generationRequestId), chapterKey,
        });
      } catch (error) {
        this.logFailure(input, chapterKey, state, contentHash, error);
        throw error;
      }

      let normalized: ReturnType<typeof normalizeChapterReview>;
      try {
        normalized = normalizeChapterReview(rawReview);
      } catch (error) {
        await this.repository.persistReviewTransition({
          generationRequestId: input.generationRequestId, chapterKey, decision: ChapterReviewDecision.FAIL, score: null,
          review: rawReview, contentHash, contentVersion: state.contentVersion, selfReviewAttemptCount: state.selfReviewAttempt,
          revisionAttemptCount: state.revisionAttempt, regenerationAttemptCount: state.regenerationAttempt, nextAction: 'FAIL_MALFORMED_REVIEW',
        });
        this.logTransition(input, chapterKey, state, contentHash, ChapterReviewDecision.FAIL, null, 'FAIL_MALFORMED_REVIEW');
        throw error;
      }

      const nextAction = this.nextAction(normalized.decision, state);
      if (normalized.decision === ChapterReviewDecision.REVISE && nextAction === 'REVISE') state.revisionAttempt += 1;
      if (normalized.decision === ChapterReviewDecision.REGENERATE && nextAction === 'REGENERATE') state.regenerationAttempt += 1;
      await this.repository.persistReviewTransition({
        generationRequestId: input.generationRequestId, chapterKey, decision: normalized.decision, score: normalized.score,
        review: normalized.feedback, contentHash, contentVersion: state.contentVersion, selfReviewAttemptCount: state.selfReviewAttempt,
        revisionAttemptCount: state.revisionAttempt, regenerationAttemptCount: state.regenerationAttempt, nextAction,
      });
      this.logTransition(input, chapterKey, state, contentHash, normalized.decision, normalized.score, nextAction);

      if (nextAction === 'ACCEPT') return { chapterKey, chapterNumber, title, chapter };
      if (nextAction === 'FAIL_QUALITY') throw this.error('CHAPTER_QUALITY_THRESHOLD_NOT_MET', 'Chapter quality review returned FAIL');
      if (nextAction === 'FAIL_RETRY_LIMIT') throw this.error('CHAPTER_REVIEW_RETRY_LIMIT_EXHAUSTED', `Quality-loop limit reached for ${normalized.decision}`);
      if (nextAction === 'REVISE') {
        chapter = await this.reviseChapter(chapter, normalized.feedback, input, data, chapterKey, chapterNumber, readerExperiencePlan, publishingProfile, state);
      } else {
        chapter = await this.generateChapter(input, data, chapterKey, chapterNumber, title, readerExperiencePlan, state);
      }
    }
  }

  private async resumePendingDecision(
    decision: ChapterReviewDecision, chapter: Record<string, unknown>, input: ChapterGenerationInput, data: Record<string, unknown>,
    chapterKey: string, chapterNumber: number, title: string, readerExperiencePlan: ReturnType<ReaderExperiencePlannerService['plan']>,
    publishingProfile: ReturnType<PublishingProfileRegistry['get']>, state: QualityLoopState,
  ) {
    if (decision === ChapterReviewDecision.REVISE) {
      return this.reviseChapter(chapter, this.objectValue((await this.repository.chapterForReview(input.generationRequestId, chapterKey))?.review), input, data, chapterKey, chapterNumber, readerExperiencePlan, publishingProfile, state);
    }
    if (decision === ChapterReviewDecision.REGENERATE) return this.generateChapter(input, data, chapterKey, chapterNumber, title, readerExperiencePlan, state);
    if (decision === ChapterReviewDecision.FAIL) throw this.error('CHAPTER_QUALITY_THRESHOLD_NOT_MET', 'Persisted chapter quality review returned FAIL');
    return chapter;
  }

  private async reviseChapter(
    chapter: Record<string, unknown>, feedback: Record<string, unknown>, input: ChapterGenerationInput, data: Record<string, unknown>, chapterKey: string,
    chapterNumber: number, readerExperiencePlan: ReturnType<ReaderExperiencePlannerService['plan']>, publishingProfile: ReturnType<PublishingProfileRegistry['get']>, state: QualityLoopState,
  ) {
    await input.substage?.('REVISION');
    const previousHash = this.contentHash(chapter);
    const revised = await this.ai.generateJson(this.prompts.correction({
      validationError: `Self-review requested a targeted revision: ${JSON.stringify(feedback)}`,
      publishingProfile, readerExperiencePlan, invalidOutput: chapter,
    }), { stage: `WRITING:${chapterKey}:REVISION`, attempt: state.revisionAttempt, bookId: String(input.bookId), generationRequestId: String(input.generationRequestId), chapterKey });
    const normalized = await this.normalizeWithRepair(revised, input, chapterKey, chapterNumber, readerExperiencePlan, publishingProfile, state, 'REVISION');
    const revisedHash = this.contentHash(normalized);
    if (revisedHash === previousHash) throw this.error('CHAPTER_STATE_TRANSITION_ERROR', 'Revision returned unchanged chapter content');
    state.contentVersion += 1;
    return this.persistNewContent(normalized, input, chapterKey, state);
  }

  private async generateChapter(
    input: ChapterGenerationInput, data: Record<string, unknown>, chapterKey: string, chapterNumber: number, title: string,
    readerExperiencePlan: ReturnType<ReaderExperiencePlannerService['plan']>, state: QualityLoopState,
  ) {
    await input.substage?.('GENERATE');
    await this.repository.markGenerating({ bookId: input.bookId, generationRequestId: input.generationRequestId, chapterPlanId: input.chapterPlanId, chapterKey, chapterNumber, title, provider: this.ai.providerKey(), model: this.ai.model('CHAPTER_WRITING') });
    const publishingProfile = this.profiles.get(readerExperiencePlan.publishingProfile);
    const generated = await this.ai.generateJson(this.prompts.chapter({
      planningContext: input.planningContext, currentChapterPlan: data, publishingProfile, readerExperiencePlan,
      previousChapterSummary: this.objectValue(input.previousChapter?.content).chapterSummary ?? null,
      previousChapterEnding: this.objectValue(input.previousChapter?.content).transitionToNextChapter ?? null,
      continuity: this.objectValue(input.previousChapter?.content).continuity ?? null,
    }), { stage: `WRITING:${chapterKey}:GENERATE`, attempt: state.regenerationAttempt, bookId: String(input.bookId), generationRequestId: String(input.generationRequestId), chapterKey });
    const chapter = await this.normalizeWithRepair(generated, input, chapterKey, chapterNumber, readerExperiencePlan, publishingProfile, state, 'GENERATE');
    if (state.regenerationAttempt > 0) state.contentVersion += 1;
    return this.persistNewContent(chapter, input, chapterKey, state);
  }

  private async persistNewContent(chapter: Record<string, unknown>, input: ChapterGenerationInput, chapterKey: string, state: QualityLoopState) {
    await input.substage?.('PERSIST');
    const continuity = {
      chapterKey, chapterSummary: chapter.chapterSummary, keyFactsIntroduced: this.arrayValue(chapter.keyFactsIntroduced),
      terminologyIntroduced: this.arrayValue(chapter.terminologyIntroduced), unresolvedThreads: this.arrayValue(chapter.unresolvedThreads),
      endingTransition: chapter.transitionToNextChapter, entitiesOrExamplesRequiringConsistency: this.arrayValue(chapter.entitiesOrExamplesRequiringConsistency),
    };
    const content = { ...chapter, continuity };
    await this.repository.persistGenerated({
      generationRequestId: input.generationRequestId, chapterKey, content, provider: this.ai.providerKey(), model: this.ai.model('CHAPTER_WRITING'),
      contentVersion: state.contentVersion, contentHash: this.contentHash(content), selfReviewAttemptCount: state.selfReviewAttempt,
      revisionAttemptCount: state.revisionAttempt, regenerationAttemptCount: state.regenerationAttempt,
      structuredRepairAttemptCount: state.repairAttempt,
    });
    return content;
  }

  private async normalizeWithRepair(
    output: Record<string, unknown>, input: ChapterGenerationInput, chapterKey: string, chapterNumber: number,
    readerExperiencePlan: ReturnType<ReaderExperiencePlannerService['plan']>, publishingProfile: ReturnType<PublishingProfileRegistry['get']>,
    state: QualityLoopState, sourceStage: 'GENERATE' | 'REVISION',
  ): Promise<Record<string, unknown>> {
    try {
      const normalized = this.structuredValidator.normalize(output, { chapterKey, chapterNumber, readerExperiencePlan });
      this.logStructured(input, chapterKey, sourceStage, state, normalized, 'VALID', [], 'SELF_REVIEW');
      return normalized;
    } catch (error) {
      if (!(error instanceof StructuredChapterValidationError)) throw error;
      const invalidHash = createHash('sha256').update(JSON.stringify(output)).digest('hex');
      if (state.invalidOutputHashes.has(invalidHash)) throw this.error('STRUCTURED_REPAIR_LOOP_DETECTED', `Identical invalid structured output repeated for ${chapterKey}`);
      state.invalidOutputHashes.add(invalidHash);
      this.logStructured(input, chapterKey, sourceStage, state, output, 'INVALID', error.issues, 'REPAIR');
      if (state.repairAttempt >= bookWritingConfig.maxStructuredRepairAttempts) throw new StructuredChapterValidationError(error.issues, chapterKey);
      state.repairAttempt += 1;
      await this.repository.markStructuredRepair(input.generationRequestId, chapterKey, state.repairAttempt, invalidHash, output, error.issues as unknown as Array<Record<string, unknown>>, sourceStage);
      return this.executeStructuredRepair(output, error.issues as unknown as Array<Record<string, unknown>>, input, chapterKey, chapterNumber, readerExperiencePlan, publishingProfile, state);
    }
  }

  private async executeStructuredRepair(
    output: Record<string, unknown>, validationErrors: Array<Record<string, unknown>>, input: ChapterGenerationInput, chapterKey: string, chapterNumber: number,
    readerExperiencePlan: ReturnType<ReaderExperiencePlannerService['plan']>, publishingProfile: ReturnType<PublishingProfileRegistry['get']>, state: QualityLoopState,
  ): Promise<Record<string, unknown>> {
    await input.substage?.('REPAIR');
    const invalidHash = createHash('sha256').update(JSON.stringify(output)).digest('hex');
    const repaired = await this.ai.generateJson(this.prompts.correction({
      validationError: JSON.stringify(validationErrors), publishingProfile, readerExperiencePlan, invalidOutput: output,
    }), { stage: `WRITING:${chapterKey}:REPAIR`, attempt: state.repairAttempt, bookId: String(input.bookId), generationRequestId: String(input.generationRequestId), chapterKey });
    const repairedHash = createHash('sha256').update(JSON.stringify(repaired)).digest('hex');
    if (repairedHash === invalidHash || state.invalidOutputHashes.has(repairedHash)) throw this.error('STRUCTURED_REPAIR_LOOP_DETECTED', `Structured repair returned unchanged invalid output for ${chapterKey}`);
    try {
      const normalized = this.structuredValidator.normalize(repaired, { chapterKey, chapterNumber, readerExperiencePlan });
      this.logStructured(input, chapterKey, 'REPAIR', state, normalized, 'VALID', [], 'SELF_REVIEW');
      return normalized;
    } catch (repairError) {
      if (repairError instanceof StructuredChapterValidationError) {
        this.logStructured(input, chapterKey, 'REPAIR', state, repaired, 'INVALID', repairError.issues, 'FAIL');
        const repairedInvalidHash = createHash('sha256').update(JSON.stringify(repaired)).digest('hex');
        await this.repository.markStructuredRepairFailed(input.generationRequestId, chapterKey, repairedInvalidHash, repaired, repairError.issues as unknown as Array<Record<string, unknown>>);
        throw new StructuredChapterValidationError(repairError.issues, chapterKey);
      }
      throw repairError;
    }
  }

  private nextAction(decision: ChapterReviewDecision, state: QualityLoopState) {
    if (decision === ChapterReviewDecision.ACCEPT) return 'ACCEPT';
    if (decision === ChapterReviewDecision.FAIL) return 'FAIL_QUALITY';
    if (decision === ChapterReviewDecision.REVISE) return state.revisionAttempt >= bookWritingConfig.maxRevisionAttempts ? 'FAIL_RETRY_LIMIT' : 'REVISE';
    return state.regenerationAttempt >= bookWritingConfig.maxRegenerationAttempts ? 'FAIL_RETRY_LIMIT' : 'REGENERATE';
  }

  private contentHash(content: Record<string, unknown>) {
    const substantiveContent = {
      chapterKey: content.chapterKey,
      chapterNumber: content.chapterNumber,
      title: content.title,
      contentBlocks: content.contentBlocks,
      chapterSummary: content.chapterSummary,
      transitionToNextChapter: content.transitionToNextChapter,
    };
    return createHash('sha256').update(JSON.stringify(substantiveContent)).digest('hex');
  }

  private persistedDecision(value: unknown) {
    return Object.values(ChapterReviewDecision).includes(value as ChapterReviewDecision) ? value as ChapterReviewDecision : null;
  }

  private logTransition(input: ChapterGenerationInput, chapterKey: string, state: QualityLoopState, hash: string, decision: ChapterReviewDecision, score: number | null, nextAction: string) {
    this.logger.log(JSON.stringify({ event: 'CHAPTER_REVIEW_TRANSITION', bookId: String(input.bookId), generationRequestId: String(input.generationRequestId), chapterKey, contentVersion: state.contentVersion, contentHash: hash.slice(0, 12), reviewDecision: decision, reviewScore: score, selfReviewAttempt: state.selfReviewAttempt, revisionAttempt: state.revisionAttempt, regenerationAttempt: state.regenerationAttempt, nextAction }));
  }

  private logFailure(input: ChapterGenerationInput, chapterKey: string, state: QualityLoopState, hash: string, error: unknown) {
    this.logger.error(JSON.stringify({ event: 'CHAPTER_REVIEW_PROVIDER_FAILURE', bookId: String(input.bookId), generationRequestId: String(input.generationRequestId), chapterKey, contentVersion: state.contentVersion, contentHash: hash.slice(0, 12), reviewDecision: null, reviewScore: null, selfReviewAttempt: state.selfReviewAttempt, revisionAttempt: state.revisionAttempt, regenerationAttempt: state.regenerationAttempt, nextAction: 'PROVIDER_RETRY_POLICY', error: error instanceof Error ? error.message : 'Provider request failed' }));
  }

  private logStructured(input: ChapterGenerationInput, chapterKey: string, stage: string, state: QualityLoopState, chapter: Record<string, unknown>, validationResult: 'VALID' | 'INVALID', validationErrors: unknown[], nextAction: string) {
    const blocks = this.arrayValue(chapter.contentBlocks).map((block) => this.objectValue(block));
    if (validationResult === 'INVALID') {
      for (const rawIssue of validationErrors) {
        const issue = this.objectValue(rawIssue);
        const blockIndex = Number(String(issue.fieldPath ?? '').match(/^contentBlocks\[(\d+)\]/)?.[1] ?? -1);
        const block = blockIndex >= 0 ? blocks[blockIndex] ?? {} : {};
        this.logger.warn(JSON.stringify({
          event: 'STRUCTURED_CHAPTER_VALIDATION_FAILURE',
          blockIndex: blockIndex >= 0 ? blockIndex : null,
          blockId: issue.blockId ?? block.id ?? null,
          blockType: issue.blockType ?? block.type ?? null,
          availableFieldNames: Object.keys(block).sort(),
          missingRequiredField: String(issue.fieldPath ?? '').split('.').at(-1) ?? null,
        }));
      }
      return;
    }
    this.logger.log(JSON.stringify({ event: 'STRUCTURED_CHAPTER_TRANSITION', bookId: String(input.bookId), generationRequestId: String(input.generationRequestId), chapterKey, stage, contentVersion: state.contentVersion, contentHash: this.contentHash(chapter).slice(0, 12), blockCount: blocks.length, blockTypes: blocks.map((block) => block.type), validationResult, validationErrors, repairAttempt: state.repairAttempt, reviewDecision: null, nextAction }));
  }

  private persistedValidationIssues(value: unknown): StructuredChapterValidationError['issues'] {
    return this.arrayValue(value).map((item) => {
      const issue = this.objectValue(item);
      return {
        blockId: typeof issue.blockId === 'string' ? issue.blockId : null,
        blockType: typeof issue.blockType === 'string' ? issue.blockType : null,
        fieldPath: typeof issue.fieldPath === 'string' ? issue.fieldPath : 'contentBlocks',
        reason: typeof issue.reason === 'string' ? issue.reason : 'Structured block remains invalid after repair',
        repairable: false,
      };
    });
  }

  private error(code: string, message: string) {
    return new ServiceUnavailableException(`${code}: ${message}`);
  }

  private objectValue(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  }

  private arrayValue(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
  }
}
