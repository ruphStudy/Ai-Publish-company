import { GenerationRequestStage } from './entities/generation-request.entity';
import type { BookLengthProfile } from './config/book-planning.config';

export interface BookPlanningContext {
  authorId: string;
  bookId: string;
  generationRequestId: string;
  categoryId: string;
  categoryBreadcrumb: Array<Record<string, unknown>>;
  bookTitle: string;
  language: string;
  requestedLength: string;
  lengthProfile: BookLengthProfile;
  targetAudience: string;
  writingStyle: string;
  additionalInstructions?: string;
  provider: string;
  model: string;
  currentStage: GenerationRequestStage;
  completedStageReferences: Record<string, string>;
  generationVersion: number;
  attempt: number;
  bookType: string;
}

export interface BookPlanningStageResult {
  outputReferenceId: string;
  output: Record<string, unknown>;
  childReferenceIds?: string[];
}

export interface BookPlanningStageHandler {
  readonly stage: GenerationRequestStage;
  readonly sequence: number;
  readonly promptTemplateKey: string;
  handle(context: BookPlanningContext, inputReferenceIds: string[]): Promise<BookPlanningStageResult>;
}
