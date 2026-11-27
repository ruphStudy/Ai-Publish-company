import type { Query } from 'mongoose';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema, Types } from 'mongoose';

export enum GenerationRequestStatus {
  PENDING = 'PENDING',
  QUEUED = 'QUEUED',
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  RETRY_PENDING = 'RETRY_PENDING',
  FAILED_RECOVERABLE = 'FAILED_RECOVERABLE',
  FAILED_NON_RECOVERABLE = 'FAILED_NON_RECOVERABLE',
  DEAD_LETTERED = 'DEAD_LETTERED',
  CANCELLED = 'CANCELLED',
  DRAFT = 'DRAFT',
}

export enum GenerationRequestStage {
  PREPARED = 'PREPARED',
  RESEARCH = 'RESEARCH',
  KNOWLEDGE_SYNTHESIS = 'KNOWLEDGE_SYNTHESIS',
  BOOK_STRATEGY = 'BOOK_STRATEGY',
  BOOK_BLUEPRINT = 'BOOK_BLUEPRINT',
  WRITING_READY = 'WRITING_READY',
  WRITING_COMPLETED = 'WRITING_COMPLETED',
  FINALIZING = 'FINALIZING',
  MANUSCRIPT_ASSEMBLY = 'MANUSCRIPT_ASSEMBLY',
  CONSISTENCY_REVIEW = 'CONSISTENCY_REVIEW',
  DUPLICATION_REVIEW = 'DUPLICATION_REVIEW',
  FACTUAL_CONFIDENCE_REVIEW = 'FACTUAL_CONFIDENCE_REVIEW',
  FRONT_MATTER_GENERATION = 'FRONT_MATTER_GENERATION',
  BACK_MATTER_GENERATION = 'BACK_MATTER_GENERATION',
  LANGUAGE_AND_STYLE_PASS = 'LANGUAGE_AND_STYLE_PASS',
  FINAL_QUALITY_EVALUATION = 'FINAL_QUALITY_EVALUATION',
  REVIEW_READY = 'REVIEW_READY',
  KNOWLEDGE = 'KNOWLEDGE',
  BLUEPRINT = 'BLUEPRINT',
  OUTLINE = 'OUTLINE',
  CHAPTER_PLANNING = 'CHAPTER_PLANNING',
  WRITING = 'WRITING',
  QUALITY_REVIEW = 'QUALITY_REVIEW',
  PRODUCTION_READY = 'PRODUCTION_READY',
}

@Schema({ timestamps: true, collection: 'generation_requests' })
export class GenerationRequest extends Document {
  @Prop({ type: Types.ObjectId, ref: 'BookProject', required: true, index: true })
  projectId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  createdBy: Types.ObjectId;

  @Prop({ type: String, enum: GenerationRequestStatus, default: GenerationRequestStatus.PENDING, index: true })
  status: GenerationRequestStatus;

  @Prop({ type: String, required: true, default: 'book-generation-v1' })
  workflowVersion: string;

  @Prop({ type: String, required: true, default: 'AUTHOR_GUIDED_SETUP' })
  generationStrategy: string;

  @Prop({ type: String, enum: GenerationRequestStage, default: GenerationRequestStage.PREPARED, index: true })
  currentStage: GenerationRequestStage;

  @Prop({ type: Number, default: 0, min: 0, max: 100 })
  progress: number;

  @Prop({ type: Number, default: 0, min: 0 })
  retryCount: number;

  @Prop({ type: Number, default: 0, min: 0 })
  providerRetryCount: number;

  @Prop({ type: String, default: 'NONE', index: true })
  recoveryState: string;

  @Prop({ type: String, default: null, index: true })
  recoveryLockId: string | null;

  @Prop({ type: Date, default: null, index: true })
  recoveryLockExpiresAt: Date | null;

  @Prop({ type: Number, default: 0, min: 0 })
  recoveryAttemptCount: number;

  @Prop({ type: String, default: null, index: true })
  failureClassification: string | null;

  @Prop({ type: Boolean, default: false, index: true })
  executionTerminal: boolean;

  @Prop({ type: Boolean, default: false, index: true })
  generationRetryable: boolean;

  @Prop({ type: Number, default: 0, min: 0 })
  retryExecutionCount: number;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  errorHistory: Array<Record<string, unknown>>;

  @Prop({ type: Date, default: null, index: true })
  lastActivityAt: Date | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  lastDurableCheckpoint: Record<string, unknown> | null;

  @Prop({ type: Number, default: 0, min: 0 })
  totalChapters: number;

  @Prop({ type: Number, default: 0, min: 0 })
  completedChapters: number;

  @Prop({ type: Boolean, default: false, index: true })
  isTestLimited: boolean;

  @Prop({ type: Number, default: null, min: 1 })
  maxChaptersLimit: number | null;

  @Prop({ type: Number, default: 0, min: 0 })
  plannedTotalChapters: number;

  @Prop({ type: String, default: null })
  failedStage: string | null;

  @Prop({ type: String, default: null })
  lastError: string | null;

  @Prop({ type: Date, default: null })
  startedAt: Date | null;

  @Prop({ type: Date, default: null })
  completedAt: Date | null;

  @Prop({ type: Date, default: null })
  cancelledAt: Date | null;

  @Prop({ type: Date, default: null, index: true })
  nextRetryAt: Date | null;

  @Prop({ type: Date, default: null, index: true })
  heartbeatAt: Date | null;

  @Prop({ type: String, default: null, index: true })
  activeExecutionId: string | null;

  @Prop({ type: String, default: null, index: true })
  activeJobId: string | null;

  @Prop({ type: String, default: 'book-planning-v1' })
  orchestrationVersion: string;

  @Prop({ type: Date, default: null })
  planningCompletedAt: Date | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  categoryHierarchy: Array<Record<string, unknown>>;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  bookSetup: Record<string, unknown>;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  orchestrationMetadata: Record<string, unknown>;

  @Prop({ type: Boolean, default: false, index: true })
  isDeleted: boolean;

  @Prop({ type: Date, default: null })
  deletedAt: Date | null;

  createdAt: Date;
  updatedAt: Date;
}

export const GenerationRequestSchema = SchemaFactory.createForClass(GenerationRequest);
GenerationRequestSchema.index({ projectId: 1, createdAt: -1 });
GenerationRequestSchema.index({ createdBy: 1, status: 1, isDeleted: 1 });
GenerationRequestSchema.index({ projectId: 1, status: 1, activeExecutionId: 1 });
GenerationRequestSchema.index({ projectId: 1, status: 1, activeJobId: 1 });
GenerationRequestSchema.index({ status: 1, nextRetryAt: 1, heartbeatAt: 1, isDeleted: 1 });
GenerationRequestSchema.index({ status: 1, recoveryLockExpiresAt: 1, heartbeatAt: 1, lastActivityAt: 1 });
GenerationRequestSchema.pre(/^find/, function (this: Query<unknown, unknown>, next) {
  if (!this.getOptions()?.includeDeleted) this.where({ isDeleted: { $ne: true } });
  next();
});
