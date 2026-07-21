import type { Query } from 'mongoose';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema, Types } from 'mongoose';
import { GenerationRequestStage } from './generation-request.entity';

export enum GenerationStageOutputStatus {
  PENDING = 'PENDING',
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  RETRY_PENDING = 'RETRY_PENDING',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
}

@Schema({ timestamps: true, collection: 'generation_stage_outputs' })
export class GenerationStageOutput extends Document {
  @Prop({ type: Types.ObjectId, ref: 'BookProject', required: true, index: true })
  bookId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'GenerationRequest', required: true, index: true })
  generationRequestId: Types.ObjectId;

  @Prop({ type: String, enum: GenerationRequestStage, required: true, index: true })
  stage: GenerationRequestStage;

  @Prop({ type: Number, default: 1, min: 1 })
  version: number;

  @Prop({ type: String, enum: GenerationStageOutputStatus, default: GenerationStageOutputStatus.COMPLETED, index: true })
  status: GenerationStageOutputStatus;

  @Prop({ type: String, default: null })
  inputReference: string | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  output: Record<string, unknown>;

  @Prop({ type: String, default: null })
  provider: string | null;

  @Prop({ type: String, default: null })
  model: string | null;

  @Prop({ type: Boolean, default: false, index: true })
  isDeleted: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export const GenerationStageOutputSchema = SchemaFactory.createForClass(GenerationStageOutput);
GenerationStageOutputSchema.index({ generationRequestId: 1, stage: 1, version: 1 }, { unique: true });
GenerationStageOutputSchema.index({ bookId: 1, stage: 1, status: 1 });
GenerationStageOutputSchema.pre(/^find/, function (this: Query<unknown, unknown>, next) {
  if (!this.getOptions()?.includeDeleted) this.where({ isDeleted: { $ne: true } });
  next();
});
