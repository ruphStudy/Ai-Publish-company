import type { Query } from 'mongoose';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema, Types } from 'mongoose';
import { GenerationRequestStage } from './generation-request.entity';
import { PublishingProfileKey, StructuredChapterQualityScores, StructuredContentBlock } from '../structured-content.types';
import { ChapterReviewDecision } from '../chapter-review-decision';

export enum BookGenerationStageStatus {
  QUEUED = 'QUEUED',
  PENDING = 'PENDING',
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  RETRY_PENDING = 'RETRY_PENDING',
  FAILED_RETRYABLE = 'FAILED_RETRYABLE',
  FAILED_FINAL = 'FAILED_FINAL',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
}

export enum BookGenerationUnitType {
  PLANNING_STAGE = 'PLANNING_STAGE',
  CHAPTER_GENERATION = 'CHAPTER_GENERATION',
  CHAPTER_REVIEW = 'CHAPTER_REVIEW',
  FINALIZATION_STAGE = 'FINALIZATION_STAGE',
}

@Schema({ timestamps: true, collection: 'book_generation_stages' })
export class BookGenerationStage {
  @Prop({ type: Types.ObjectId, ref: 'BookProject', required: true, index: true })
  bookId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'GenerationRequest', required: true, index: true })
  generationRequestId: Types.ObjectId;

  @Prop({ type: String, enum: GenerationRequestStage, required: true, index: true })
  stage: GenerationRequestStage;

  @Prop({ type: String, enum: BookGenerationUnitType, default: BookGenerationUnitType.PLANNING_STAGE, index: true })
  unitType: BookGenerationUnitType;

  @Prop({ type: String, default: null, index: true })
  executionKey: string | null;

  @Prop({ type: String, default: null, index: true })
  operation: string | null;

  @Prop({ type: String, default: null, index: true })
  chapterKey: string | null;

  @Prop({ type: Number, default: 1, min: 1 })
  stageVersion: number;

  @Prop({ type: Number, required: true, min: 1 })
  sequence: number;

  @Prop({ type: String, enum: BookGenerationStageStatus, default: BookGenerationStageStatus.PENDING, index: true })
  status: BookGenerationStageStatus;

  @Prop({ type: [String], default: [] })
  inputReferenceIds: string[];

  @Prop({ type: String, default: null })
  inputFingerprint: string | null;

  @Prop({ type: String, default: null })
  outputReferenceId: string | null;

  @Prop({ type: String, default: null })
  outputFingerprint: string | null;

  @Prop({ type: String, default: null })
  artifactChecksum: string | null;

  @Prop({ type: String, required: true })
  promptTemplateKey: string;

  @Prop({ type: String, required: true, default: 'v1' })
  promptVersion: string;

  @Prop({ type: String, default: null })
  provider: string | null;

  @Prop({ type: String, default: null })
  model: string | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  generationParameters: Record<string, unknown>;

  @Prop({ type: Number, default: 0, min: 0 })
  attemptCount: number;

  @Prop({ type: Date, default: null })
  startedAt: Date | null;

  @Prop({ type: Date, default: null })
  completedAt: Date | null;

  @Prop({ type: Date, default: null })
  failedAt: Date | null;

  @Prop({ type: Date, default: null, index: true })
  heartbeatAt: Date | null;

  @Prop({ type: Date, default: null, index: true })
  nextRetryAt: Date | null;

  @Prop({ type: String, default: null })
  lastErrorCode: string | null;

  @Prop({ type: String, default: null })
  lastErrorSummary: string | null;

  @Prop({ type: Boolean, default: false, index: true })
  isDeleted: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export const BookGenerationStageSchema = SchemaFactory.createForClass(BookGenerationStage);
BookGenerationStageSchema.index({ generationRequestId: 1, stage: 1, stageVersion: 1 }, { unique: true });
BookGenerationStageSchema.index({ executionKey: 1 }, { unique: true, sparse: true });
BookGenerationStageSchema.index({ generationRequestId: 1, unitType: 1, stage: 1, operation: 1, chapterKey: 1, stageVersion: 1 });
BookGenerationStageSchema.index({ status: 1, heartbeatAt: 1, nextRetryAt: 1, isDeleted: 1 });
BookGenerationStageSchema.pre(/^find/, function (this: Query<unknown, unknown>, next) {
  if (!this.getOptions()?.includeDeleted) this.where({ isDeleted: { $ne: true } });
  next();
});

function artifactSchema(collection: string) {
  @Schema({ timestamps: true, collection })
  class Artifact extends Document {
    @Prop({ type: Types.ObjectId, ref: 'BookProject', required: true, index: true })
    bookId: Types.ObjectId;

    @Prop({ type: Types.ObjectId, ref: 'GenerationRequest', required: true, index: true })
    generationRequestId: Types.ObjectId;

    @Prop({ type: Number, default: 1, min: 1, index: true })
    version: number;

    @Prop({ type: String, required: true, index: true })
    artifactKey: string;

    @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
    data: Record<string, unknown>;

    @Prop({ type: [String], default: [] })
    sourceReferenceIds: string[];

    @Prop({ type: Boolean, default: false, index: true })
    isDeleted: boolean;
  }
  const schema = SchemaFactory.createForClass(Artifact);
  schema.index({ generationRequestId: 1, artifactKey: 1, version: 1 }, { unique: true });
  schema.pre(/^find/, function (this: Query<unknown, unknown>, next) {
    if (!this.getOptions()?.includeDeleted) this.where({ isDeleted: { $ne: true } });
    next();
  });
  return { Artifact, schema };
}

export const ResearchResultDefinition = artifactSchema('research_results');
export class ResearchResult extends ResearchResultDefinition.Artifact {}
export const ResearchResultSchema = ResearchResultDefinition.schema;

export const ResearchReferenceDefinition = artifactSchema('research_references');
export class ResearchReference extends ResearchReferenceDefinition.Artifact {}
export const ResearchReferenceSchema = ResearchReferenceDefinition.schema;

export const KnowledgeBaseDefinition = artifactSchema('knowledge_bases');
export class KnowledgeBase extends KnowledgeBaseDefinition.Artifact {}
export const KnowledgeBaseSchema = KnowledgeBaseDefinition.schema;

export const KnowledgeItemDefinition = artifactSchema('knowledge_items');
export class KnowledgeItem extends KnowledgeItemDefinition.Artifact {}
export const KnowledgeItemSchema = KnowledgeItemDefinition.schema;

export const BookStrategyPlanDefinition = artifactSchema('book_strategies');
export class BookStrategyPlan extends BookStrategyPlanDefinition.Artifact {}
export const BookStrategyPlanSchema = BookStrategyPlanDefinition.schema;

export const BookBlueprintPlanDefinition = artifactSchema('book_blueprint_plans');
export class BookBlueprintPlan extends BookBlueprintPlanDefinition.Artifact {}
export const BookBlueprintPlanSchema = BookBlueprintPlanDefinition.schema;

export const BookOutlinePlanDefinition = artifactSchema('book_outlines');
export class BookOutlinePlan extends BookOutlinePlanDefinition.Artifact {}
export const BookOutlinePlanSchema = BookOutlinePlanDefinition.schema;

export const BookOutlineNodeDefinition = artifactSchema('book_outline_nodes');
export class BookOutlineNode extends BookOutlineNodeDefinition.Artifact {}
export const BookOutlineNodeSchema = BookOutlineNodeDefinition.schema;

export const ChapterPlanDefinition = artifactSchema('chapter_plans');
export class ChapterPlan extends ChapterPlanDefinition.Artifact {}
export const ChapterPlanSchema = ChapterPlanDefinition.schema;

export enum ChapterGenerationStatus {
  PLANNED = 'PLANNED',
  GENERATING = 'GENERATING',
  GENERATED = 'GENERATED',
  REVIEWING = 'REVIEWING',
  REVIEWED = 'REVIEWED',
  RETRY_PENDING = 'RETRY_PENDING',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
}

export enum ChapterReviewStatus {
  PENDING = 'PENDING',
  PASSED = 'PASSED',
  RECOVERABLE = 'RECOVERABLE',
  FAILED = 'FAILED',
}

@Schema({ timestamps: true, collection: 'generated_chapters' })
export class GeneratedChapter {
  @Prop({ type: Types.ObjectId, ref: 'BookProject', required: true, index: true })
  bookId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'GenerationRequest', required: true, index: true })
  generationRequestId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ChapterPlan', required: true, index: true })
  chapterPlanId: Types.ObjectId;

  @Prop({ type: String, required: true, index: true })
  chapterKey: string;

  @Prop({ type: Number, required: true, min: 1, index: true })
  chapterNumber: number;

  @Prop({ type: String, required: true })
  title: string;

  @Prop({ type: Number, default: 1, min: 1 })
  version: number;

  @Prop({ type: String, enum: ChapterGenerationStatus, default: ChapterGenerationStatus.GENERATING, index: true })
  generationStatus: ChapterGenerationStatus;

  @Prop({ type: String, enum: ChapterReviewStatus, default: ChapterReviewStatus.PENDING, index: true })
  reviewStatus: ChapterReviewStatus;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  content: Record<string, unknown>;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  contentBlocks: StructuredContentBlock[];

  @Prop({ type: String, enum: PublishingProfileKey, default: PublishingProfileKey.GENERAL_NONFICTION, index: true })
  publishingProfile: PublishingProfileKey;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  structuredQualityScores: StructuredChapterQualityScores | null;

  @Prop({ type: Number, default: 1, min: 1 })
  contentVersion: number;

  @Prop({ type: String, default: null, index: true })
  contentHash: string | null;

  @Prop({ type: String, enum: ChapterReviewDecision, default: null })
  reviewDecision: ChapterReviewDecision | null;

  @Prop({ type: Number, default: null, min: 0, max: 100 })
  reviewScore: number | null;

  @Prop({ type: Number, default: 0, min: 0 })
  selfReviewAttemptCount: number;

  @Prop({ type: Number, default: 0, min: 0 })
  revisionAttemptCount: number;

  @Prop({ type: Number, default: 0, min: 0 })
  regenerationAttemptCount: number;

  @Prop({ type: Number, default: 0, min: 0 })
  structuredRepairAttemptCount: number;

  @Prop({ type: String, default: null })
  lastInvalidStructuredHash: string | null;

  @Prop({ type: String, default: null })
  chapterWorkflowStage: string | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  pendingStructuredOutput: Record<string, unknown> | null;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  structuredValidationErrors: Array<Record<string, unknown>>;

  @Prop({ type: String, default: null })
  structuredRepairSourceStage: string | null;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  reviewHistory: Array<Record<string, unknown>>;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  review: Record<string, unknown>;

  @Prop({ type: String, default: null })
  provider: string | null;

  @Prop({ type: String, default: null })
  model: string | null;

  @Prop({ type: Number, default: 0, min: 0 })
  retryCount: number;

  @Prop({ type: String, default: null })
  lastError: string | null;

  @Prop({ type: Boolean, default: false, index: true })
  isDeleted: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export const GeneratedChapterSchema = SchemaFactory.createForClass(GeneratedChapter);
GeneratedChapterSchema.index({ generationRequestId: 1, chapterKey: 1, version: 1 }, { unique: true });
GeneratedChapterSchema.index({ bookId: 1, chapterNumber: 1, generationStatus: 1 });
GeneratedChapterSchema.pre(/^find/, function (this: Query<unknown, unknown>, next) {
  if (!this.getOptions()?.includeDeleted) this.where({ isDeleted: { $ne: true } });
  next();
});

export const ManuscriptAssemblyDefinition = artifactSchema('manuscript_assemblies');
export class ManuscriptAssembly extends ManuscriptAssemblyDefinition.Artifact {}
export const ManuscriptAssemblySchema = ManuscriptAssemblyDefinition.schema;

export const ManuscriptFindingDefinition = artifactSchema('manuscript_findings');
export class ManuscriptFinding extends ManuscriptFindingDefinition.Artifact {}
export const ManuscriptFindingSchema = ManuscriptFindingDefinition.schema;

export const ManuscriptRevisionDefinition = artifactSchema('manuscript_revisions');
export class ManuscriptRevision extends ManuscriptRevisionDefinition.Artifact {}
export const ManuscriptRevisionSchema = ManuscriptRevisionDefinition.schema;

export const FrontMatterItemDefinition = artifactSchema('front_matter_items');
export class FrontMatterItem extends FrontMatterItemDefinition.Artifact {}
export const FrontMatterItemSchema = FrontMatterItemDefinition.schema;

export const BackMatterItemDefinition = artifactSchema('back_matter_items');
export class BackMatterItem extends BackMatterItemDefinition.Artifact {}
export const BackMatterItemSchema = BackMatterItemDefinition.schema;

export const GlossaryItemDefinition = artifactSchema('glossary_items');
export class GlossaryItem extends GlossaryItemDefinition.Artifact {}
export const GlossaryItemSchema = GlossaryItemDefinition.schema;

export const QualityEvaluationDefinition = artifactSchema('quality_evaluations');
export class QualityEvaluation extends QualityEvaluationDefinition.Artifact {}
export const QualityEvaluationSchema = QualityEvaluationDefinition.schema;

export const ManuscriptVersionDefinition = artifactSchema('manuscript_versions');
export class ManuscriptVersion extends ManuscriptVersionDefinition.Artifact {}
export const ManuscriptVersionSchema = ManuscriptVersionDefinition.schema;
