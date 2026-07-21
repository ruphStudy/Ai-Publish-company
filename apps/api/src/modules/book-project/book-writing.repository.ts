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
    return this.chapters.findOne({ generationRequestId, chapterKey, version: 1, generationStatus: { $in: [ChapterGenerationStatus.GENERATED, ChapterGenerationStatus.REVIEWING, ChapterGenerationStatus.RETRY_PENDING] }, content: { $ne: {} } }).lean().exec();
  }

  async previousReviewedChapter(generationRequestId: Types.ObjectId, chapterNumber: number) {
    return this.chapters.findOne({ generationRequestId, chapterNumber: { $lt: chapterNumber }, generationStatus: ChapterGenerationStatus.REVIEWED }).sort({ chapterNumber: -1 }).lean().exec();
  }

  countReviewed(generationRequestId: Types.ObjectId) {
    return this.chapters.countDocuments({ generationRequestId, generationStatus: ChapterGenerationStatus.REVIEWED, reviewStatus: ChapterReviewStatus.PASSED, isDeleted: { $ne: true } }).exec();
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

  async persistGenerated(input: { generationRequestId: Types.ObjectId; chapterKey: string; content: Record<string, unknown>; provider: string; model: string }) {
    await this.chapters.updateOne(
      { generationRequestId: input.generationRequestId, chapterKey: input.chapterKey, version: 1 },
      { $set: { content: input.content, provider: input.provider, model: input.model, generationStatus: ChapterGenerationStatus.GENERATED } },
    ).exec();
  }

  async markReviewing(generationRequestId: Types.ObjectId, chapterKey: string) {
    await this.chapters.updateOne(
      { generationRequestId, chapterKey, version: 1 },
      { $set: { generationStatus: ChapterGenerationStatus.REVIEWING, reviewStatus: ChapterReviewStatus.PENDING } },
    ).exec();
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
}
