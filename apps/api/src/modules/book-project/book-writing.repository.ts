import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  BookBlueprintPlan,
  BookOutlinePlan,
  BookStrategyPlan,
  ChapterGenerationStatus,
  ChapterPlan,
  ChapterReviewStatus,
  GeneratedChapter,
  KnowledgeBase,
  ResearchResult,
} from './entities/book-generation-artifacts.entity';
import { ChapterReviewDecision } from './chapter-review-decision';
import { withMongoPersistenceRetry } from '../../core/platform/mongodb-persistence-retry';

@Injectable()
export class BookWritingRepository {
  constructor(
    @InjectModel(ResearchResult.name) private readonly researchResults: Model<ResearchResult>,
    @InjectModel(KnowledgeBase.name) private readonly knowledgeBases: Model<KnowledgeBase>,
    @InjectModel(BookStrategyPlan.name) private readonly strategies: Model<BookStrategyPlan>,
    @InjectModel(BookBlueprintPlan.name) private readonly blueprints: Model<BookBlueprintPlan>,
    @InjectModel(BookOutlinePlan.name) private readonly outlines: Model<BookOutlinePlan>,
    @InjectModel(ChapterPlan.name) private readonly chapterPlans: Model<ChapterPlan>,
    @InjectModel(GeneratedChapter.name) private readonly chapters: Model<GeneratedChapter>,
  ) {}

  async planningContext(generationRequestId: Types.ObjectId) {
    const [research, knowledgeBase, strategy, blueprint, outline] = await Promise.all([
      this.researchResults.findOne({ generationRequestId, artifactKey: 'research-result', version: 1 }).lean(),
      this.knowledgeBases.findOne({ generationRequestId, artifactKey: 'knowledge-base', version: 1 }).lean(),
      this.strategies.findOne({ generationRequestId, artifactKey: 'book-strategy', version: 1 }).lean(),
      this.blueprints.findOne({ generationRequestId, artifactKey: 'book-blueprint', version: 1 }).lean(),
      this.outlines.findOne({ generationRequestId, artifactKey: 'book-outline', version: 1 }).lean(),
    ]);
    if (!research || !knowledgeBase || !strategy || !blueprint || !outline) {
      throw new ServiceUnavailableException('Book planning artifacts are incomplete');
    }
    return {
      research: this.pick(research.data, ['normalizedTopic', 'primarySubject', 'keyThemes', 'importantConcepts', 'terminology', 'factualAreasRequiringCaution']),
      knowledgeBase: this.compactKnowledge(knowledgeBase.data),
      strategy: this.pick(strategy.data, ['refinedTitle', 'subtitle', 'bookPromise', 'readerTransformation', 'primaryAudience', 'tone', 'voice', 'complexityLevel', 'estimatedTotalWordCount', 'estimatedChapterCount', 'inclusionRules', 'exclusionRules', 'safetyOrSensitivityConsiderations']),
      blueprint: this.pick(blueprint.data, ['bookIdentity', 'bookPromise', 'progressionModel', 'chapterSequenceStrategy', 'teachingOrNarrativePattern', 'exampleStrategy', 'caseStudyStrategy', 'summaryStrategy', 'exerciseOrActionStepStrategy', 'transitionStrategy', 'consistencyRules', 'terminologyRules', 'repetitionControlRules', 'writingConstraints']),
      outline: this.compactOutline(outline.data),
    };
  }

  chapterPlansForRequest(generationRequestId: Types.ObjectId) {
    return this.chapterPlans.find({ generationRequestId }).sort({ 'data.chapterNumber': 1, artifactKey: 1 }).lean().exec();
  }

  reviewedChapter(generationRequestId: Types.ObjectId, chapterKey: string) {
    return this.chapters.findOne({ generationRequestId, chapterKey, version: 1, generationStatus: ChapterGenerationStatus.REVIEWED, reviewStatus: ChapterReviewStatus.PASSED }).lean().exec();
  }

  chapterForReview(generationRequestId: Types.ObjectId, chapterKey: string) {
    return this.chapters.findOne({ generationRequestId, chapterKey, version: 1, generationStatus: { $in: [ChapterGenerationStatus.GENERATING, ChapterGenerationStatus.GENERATED, ChapterGenerationStatus.REVIEWING, ChapterGenerationStatus.RETRY_PENDING] }, $or: [{ content: { $ne: {} } }, { pendingStructuredOutput: { $ne: null } }] }).lean().exec();
  }

  async previousReviewedChapter(generationRequestId: Types.ObjectId, chapterNumber: number) {
    return this.chapters.findOne({ generationRequestId, chapterNumber: { $lt: chapterNumber }, generationStatus: ChapterGenerationStatus.REVIEWED }).sort({ chapterNumber: -1 }).lean().exec();
  }

  countReviewed(generationRequestId: Types.ObjectId) {
    return this.chapters.countDocuments({ generationRequestId, generationStatus: ChapterGenerationStatus.REVIEWED, reviewStatus: ChapterReviewStatus.PASSED, isDeleted: { $ne: true } }).exec();
  }

  countReviewedChapters(generationRequestId: Types.ObjectId, chapterKeys: string[]) {
    return this.chapters.countDocuments({ generationRequestId, chapterKey: { $in: chapterKeys }, generationStatus: ChapterGenerationStatus.REVIEWED, reviewStatus: ChapterReviewStatus.PASSED, isDeleted: { $ne: true } }).exec();
  }

  async saveReaderExperiencePlan(chapterPlanId: Types.ObjectId, readerExperiencePlan: Record<string, unknown>, publishingProfile: string) {
    await this.chapterPlans.updateOne(
      { _id: chapterPlanId },
      { $set: { 'data.readerExperiencePlan': readerExperiencePlan, 'data.publishingProfile': publishingProfile } },
    ).exec();
  }

  async markGenerating(input: { bookId: Types.ObjectId; generationRequestId: Types.ObjectId; chapterPlanId: Types.ObjectId; chapterKey: string; chapterNumber: number; title: string; provider: string; model: string }) {
    await this.chapters.findOneAndUpdate(
      { generationRequestId: input.generationRequestId, chapterKey: input.chapterKey, version: 1 },
      {
        $setOnInsert: {
          bookId: input.bookId,
          generationRequestId: input.generationRequestId,
          chapterPlanId: input.chapterPlanId,
          chapterKey: input.chapterKey,
          chapterNumber: input.chapterNumber,
          title: input.title,
          version: 1,
          retryCount: 0,
          contentVersion: 1,
          selfReviewAttemptCount: 0,
          revisionAttemptCount: 0,
          regenerationAttemptCount: 0,
          structuredRepairAttemptCount: 0,
        },
        $set: {
          generationStatus: ChapterGenerationStatus.GENERATING,
          reviewStatus: ChapterReviewStatus.PENDING,
          provider: input.provider,
          model: input.model,
          lastError: null,
        },
      },
      { upsert: true, new: true },
    ).exec();
  }

  async persistGenerated(input: {
    generationRequestId: Types.ObjectId; chapterKey: string; content: Record<string, unknown>; provider: string; model: string;
    contentVersion?: number; contentHash?: string; selfReviewAttemptCount?: number; revisionAttemptCount?: number; regenerationAttemptCount?: number; structuredRepairAttemptCount?: number;
  }) {
    const blocks = Array.isArray(input.content.contentBlocks) ? input.content.contentBlocks : [];
    await this.mandatoryPersistence('chapter.persistGenerated', input.generationRequestId, () => this.chapters.updateOne(
      { generationRequestId: input.generationRequestId, chapterKey: input.chapterKey, version: 1 },
      { $set: {
        content: input.content,
        contentBlocks: blocks,
        publishingProfile: input.content.publishingProfile,
        structuredQualityScores: input.content.qualityScores,
        provider: input.provider,
        model: input.model,
        generationStatus: ChapterGenerationStatus.GENERATED,
        reviewStatus: ChapterReviewStatus.PENDING,
        chapterWorkflowStage: 'SELF_REVIEW',
        reviewDecision: null,
        reviewScore: null,
        ...(input.contentVersion !== undefined ? { contentVersion: input.contentVersion } : {}),
        ...(input.contentHash !== undefined ? { contentHash: input.contentHash } : {}),
        ...(input.selfReviewAttemptCount !== undefined ? { selfReviewAttemptCount: input.selfReviewAttemptCount } : {}),
        ...(input.revisionAttemptCount !== undefined ? { revisionAttemptCount: input.revisionAttemptCount } : {}),
        ...(input.regenerationAttemptCount !== undefined ? { regenerationAttemptCount: input.regenerationAttemptCount } : {}),
        ...(input.structuredRepairAttemptCount !== undefined ? { structuredRepairAttemptCount: input.structuredRepairAttemptCount } : {}),
      }, $unset: { pendingStructuredOutput: 1, structuredValidationErrors: 1, structuredRepairSourceStage: 1 } },
    ).exec());
  }

  async markReviewing(generationRequestId: Types.ObjectId, chapterKey: string, input?: { contentHash: string; contentVersion: number; selfReviewAttemptCount: number; revisionAttemptCount: number; regenerationAttemptCount: number }) {
    await this.mandatoryPersistence('chapter.markReviewing', generationRequestId, () => this.chapters.updateOne(
      { generationRequestId, chapterKey, version: 1 },
      { $set: { generationStatus: ChapterGenerationStatus.REVIEWING, reviewStatus: ChapterReviewStatus.PENDING, chapterWorkflowStage: 'SELF_REVIEW', ...(input ?? {}) } },
    ).exec());
  }

  async markStructuredRepair(generationRequestId: Types.ObjectId, chapterKey: string, repairAttempt: number, invalidOutputHash: string, invalidOutput: Record<string, unknown>, validationErrors: Array<Record<string, unknown>>, sourceStage: string) {
    await this.mandatoryPersistence('chapter.markStructuredRepair', generationRequestId, () => this.chapters.updateOne(
      { generationRequestId, chapterKey, version: 1 },
      { $set: { structuredRepairAttemptCount: repairAttempt, lastInvalidStructuredHash: invalidOutputHash, chapterWorkflowStage: 'REPAIR', pendingStructuredOutput: invalidOutput, structuredValidationErrors: validationErrors, structuredRepairSourceStage: sourceStage } },
    ).exec());
  }

  async markStructuredRepairFailed(generationRequestId: Types.ObjectId, chapterKey: string, invalidOutputHash: string, invalidOutput: Record<string, unknown>, validationErrors: Array<Record<string, unknown>>) {
    await this.mandatoryPersistence('chapter.markStructuredRepairFailed', generationRequestId, () => this.chapters.updateOne(
      { generationRequestId, chapterKey, version: 1 },
      { $set: { lastInvalidStructuredHash: invalidOutputHash, chapterWorkflowStage: 'REPAIR_FAILED', pendingStructuredOutput: invalidOutput, structuredValidationErrors: validationErrors } },
    ).exec());
  }

  async persistReviewTransition(input: {
    generationRequestId: Types.ObjectId; chapterKey: string; decision: ChapterReviewDecision; score: number | null;
    review: Record<string, unknown>; contentHash: string; contentVersion: number; selfReviewAttemptCount: number;
    revisionAttemptCount: number; regenerationAttemptCount: number; nextAction: string;
  }) {
    const accepted = input.decision === ChapterReviewDecision.ACCEPT;
    const now = new Date();
    await this.mandatoryPersistence('chapter.persistReviewTransition', input.generationRequestId, () => this.chapters.updateOne(
      { generationRequestId: input.generationRequestId, chapterKey: input.chapterKey, version: 1 },
      {
        $set: {
          review: input.review,
          reviewDecision: input.decision,
          reviewScore: input.score,
          reviewStatus: accepted ? ChapterReviewStatus.PASSED : input.decision === ChapterReviewDecision.FAIL ? ChapterReviewStatus.FAILED : ChapterReviewStatus.RECOVERABLE,
          generationStatus: accepted ? ChapterGenerationStatus.REVIEWED : ChapterGenerationStatus.REVIEWING,
          contentHash: input.contentHash,
          contentVersion: input.contentVersion,
          selfReviewAttemptCount: input.selfReviewAttemptCount,
          revisionAttemptCount: input.revisionAttemptCount,
          regenerationAttemptCount: input.regenerationAttemptCount,
          chapterWorkflowStage: accepted ? 'COMPLETE' : input.nextAction,
        },
        $push: {
          reviewHistory: {
            decision: input.decision, score: input.score, feedback: input.review, contentHash: input.contentHash,
            contentVersion: input.contentVersion, selfReviewAttempt: input.selfReviewAttemptCount,
            revisionAttempt: input.revisionAttemptCount, regenerationAttempt: input.regenerationAttemptCount,
            nextAction: input.nextAction, updatedAt: now,
          },
        },
      },
    ).exec());
  }

  async persistReviewed(input: { generationRequestId: Types.ObjectId; chapterKey: string; review: Record<string, unknown>; reviewStatus: ChapterReviewStatus }) {
    await this.chapters.updateOne(
      { generationRequestId: input.generationRequestId, chapterKey: input.chapterKey, version: 1 },
      { $set: { review: input.review, reviewStatus: input.reviewStatus, generationStatus: input.reviewStatus === ChapterReviewStatus.PASSED ? ChapterGenerationStatus.REVIEWED : ChapterGenerationStatus.FAILED } },
    ).exec();
  }

  async markFailed(generationRequestId: Types.ObjectId, chapterKey: string, error: unknown) {
    await this.chapters.updateOne(
      { generationRequestId, chapterKey, version: 1 },
      { $set: { generationStatus: ChapterGenerationStatus.RETRY_PENDING, reviewStatus: ChapterReviewStatus.FAILED, lastError: (error instanceof Error ? error.message : 'Chapter generation failed').slice(0, 500) }, $inc: { retryCount: 1 } },
    ).exec();
  }

  private pick(data: Record<string, unknown>, keys: string[]) {
    return Object.fromEntries(keys.map((key) => [key, data[key]]).filter(([, value]) => value !== undefined));
  }

  private compactKnowledge(data: Record<string, unknown>) {
    const items = Array.isArray(data.items) ? data.items : [];
    return {
      coreKnowledgeSummary: data.coreKnowledgeSummary,
      knowledgeDomains: data.knowledgeDomains,
      items: items.map((item) => this.pick(item as Record<string, unknown>, ['key', 'type', 'title', 'summary', 'sourceReferenceIds', 'confidence', 'applicableChaptersOrThemes'])),
      claimVerificationRequirements: data.claimVerificationRequirements,
      contentBoundaries: data.contentBoundaries,
      glossaryCandidates: data.glossaryCandidates,
    };
  }

  private compactOutline(data: Record<string, unknown>) {
    const nodes = Array.isArray(data.nodes) ? data.nodes : [];
    return {
      totalPlannedWordCount: data.totalPlannedWordCount,
      nodes: nodes.map((node) => this.pick(node as Record<string, unknown>, ['key', 'parentKey', 'level', 'order', 'title', 'purpose', 'summary', 'knowledgeKeys', 'researchReferenceIds', 'transitionIntent'])),
    };
  }

  private async mandatoryPersistence<T>(operation: string, generationRequestId: Types.ObjectId, action: () => Promise<T>) {
    try {
      return await withMongoPersistenceRetry({ operation, generationRequestId: String(generationRequestId), stage: 'WRITING' }, action);
    } catch (error) {
      throw new ServiceUnavailableException(`DATABASE_PERSISTENCE_FAILED: ${operation}: ${error instanceof Error ? error.message : 'unknown database error'}`);
    }
  }
}
