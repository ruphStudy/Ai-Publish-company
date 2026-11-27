import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { CategoryModule } from '../category/category.module';
import {
  BOOK_PROJECT_CONFIG_TOKEN,
  loadBookProjectConfig,
} from './config/book-project.config';
import { BookProjectController } from './book-project.controller';
import { BookProjectFactory } from './book-project.factory';
import { BookProjectMapper } from './book-project.mapper';
import { BookProjectRepository } from './book-project.repository';
import { BookProjectService } from './book-project.service';
import { BookProjectValidator } from './book-project.validator';
import {
  BookProject,
  BookProjectSchema,
} from './entities/book-project.entity';
import {
  GenerationRequest,
  GenerationRequestSchema,
} from './entities/generation-request.entity';
import {
  GenerationStageOutput,
  GenerationStageOutputSchema,
} from './entities/generation-stage-output.entity';
import {
  BookBlueprintPlan,
  BookBlueprintPlanSchema,
  BookGenerationStage,
  BookGenerationStageSchema,
  BookOutlineNode,
  BookOutlineNodeSchema,
  BookOutlinePlan,
  BookOutlinePlanSchema,
  BookStrategyPlan,
  BookStrategyPlanSchema,
  ChapterPlan,
  ChapterPlanSchema,
  GeneratedChapter,
  GeneratedChapterSchema,
  BackMatterItem,
  BackMatterItemSchema,
  FrontMatterItem,
  FrontMatterItemSchema,
  GlossaryItem,
  GlossaryItemSchema,
  ManuscriptAssembly,
  ManuscriptAssemblySchema,
  ManuscriptFinding,
  ManuscriptFindingSchema,
  ManuscriptRevision,
  ManuscriptRevisionSchema,
  ManuscriptVersion,
  ManuscriptVersionSchema,
  QualityEvaluation,
  QualityEvaluationSchema,
  KnowledgeBase,
  KnowledgeBaseSchema,
  KnowledgeItem,
  KnowledgeItemSchema,
  ResearchReference,
  ResearchReferenceSchema,
  ResearchResult,
  ResearchResultSchema,
} from './entities/book-generation-artifacts.entity';
import { BackgroundJobModule } from '../background-jobs/background-job.module';
import { GenerationOrchestrator } from './generation-orchestrator.service';
import { GenerationOrchestratorJobHandler } from './generation-orchestrator-job.handler';
import { BookPlanningAiProvider } from './book-planning-ai.provider';
import { BookPlanningArtifactRepository } from './book-planning-artifact.repository';
import { BookPlanningJobHandler } from './book-planning-job.handler';
import { BookPlanningOrchestrator } from './book-planning-orchestrator.service';
import { BookPlanningPromptBuilder } from './book-planning-prompt.builder';
import {
  BookBlueprintStageHandler,
  BookStrategyStageHandler,
  ChapterPlanningStageHandler,
  KnowledgeSynthesisStageHandler,
  OutlineStageHandler,
  ResearchStageHandler,
} from './book-planning-stage.handlers';
import { BookChapterGenerationService } from './book-chapter-generation.service';
import { BookWritingAiProvider } from './book-writing-ai.provider';
import { BookWritingJobHandler } from './book-writing-job.handler';
import { BookWritingOrchestrator } from './book-writing-orchestrator.service';
import { BookWritingPromptBuilder } from './book-writing-prompt.builder';
import { BookWritingRepository } from './book-writing.repository';
import { BookFinalizationAiProvider } from './book-finalization-ai.provider';
import { BookFinalizationJobHandler } from './book-finalization-job.handler';
import { BookFinalizationOrchestrator } from './book-finalization-orchestrator.service';
import { BookFinalizationPromptBuilder } from './book-finalization-prompt.builder';
import { BookFinalizationRepository } from './book-finalization.repository';
import { BookReviewReaderService } from './book-review-reader.service';
import { BookGenerationRecoveryService } from './book-generation-recovery.service';
import { PublishingProfileRegistry } from './publishing-profile.registry';
import { ReaderExperiencePlannerService } from './reader-experience-planner.service';
import { StructuredChapterQualityService } from './structured-chapter-quality.service';
import { StructuredChapterValidator } from './structured-chapter.validator';

@Module({
  imports: [
    CategoryModule,
    BackgroundJobModule,
    MongooseModule.forFeature([
      { name: BookProject.name, schema: BookProjectSchema },
      { name: GenerationRequest.name, schema: GenerationRequestSchema },
      { name: GenerationStageOutput.name, schema: GenerationStageOutputSchema },
      { name: BookGenerationStage.name, schema: BookGenerationStageSchema },
      { name: ResearchResult.name, schema: ResearchResultSchema },
      { name: ResearchReference.name, schema: ResearchReferenceSchema },
      { name: KnowledgeBase.name, schema: KnowledgeBaseSchema },
      { name: KnowledgeItem.name, schema: KnowledgeItemSchema },
      { name: BookStrategyPlan.name, schema: BookStrategyPlanSchema },
      { name: BookBlueprintPlan.name, schema: BookBlueprintPlanSchema },
      { name: BookOutlinePlan.name, schema: BookOutlinePlanSchema },
      { name: BookOutlineNode.name, schema: BookOutlineNodeSchema },
      { name: ChapterPlan.name, schema: ChapterPlanSchema },
      { name: GeneratedChapter.name, schema: GeneratedChapterSchema },
      { name: ManuscriptAssembly.name, schema: ManuscriptAssemblySchema },
      { name: ManuscriptFinding.name, schema: ManuscriptFindingSchema },
      { name: ManuscriptRevision.name, schema: ManuscriptRevisionSchema },
      { name: FrontMatterItem.name, schema: FrontMatterItemSchema },
      { name: BackMatterItem.name, schema: BackMatterItemSchema },
      { name: GlossaryItem.name, schema: GlossaryItemSchema },
      { name: QualityEvaluation.name, schema: QualityEvaluationSchema },
      { name: ManuscriptVersion.name, schema: ManuscriptVersionSchema },
    ]),
  ],
  controllers: [BookProjectController],
  providers: [
    {
      provide: BOOK_PROJECT_CONFIG_TOKEN,
      useFactory: loadBookProjectConfig,
    },
    BookProjectFactory,
    BookProjectValidator,
    BookProjectMapper,
    BookProjectRepository,
    BookProjectService,
    GenerationOrchestrator,
    GenerationOrchestratorJobHandler,
    BookPlanningAiProvider,
    BookPlanningArtifactRepository,
    BookPlanningPromptBuilder,
    ResearchStageHandler,
    KnowledgeSynthesisStageHandler,
    BookStrategyStageHandler,
    BookBlueprintStageHandler,
    OutlineStageHandler,
    ChapterPlanningStageHandler,
    BookPlanningOrchestrator,
    BookPlanningJobHandler,
    BookWritingAiProvider,
    BookWritingPromptBuilder,
    BookWritingRepository,
    PublishingProfileRegistry,
    ReaderExperiencePlannerService,
    StructuredChapterQualityService,
    StructuredChapterValidator,
    BookChapterGenerationService,
    BookWritingOrchestrator,
    BookWritingJobHandler,
    BookFinalizationAiProvider,
    BookFinalizationPromptBuilder,
    BookFinalizationRepository,
    BookFinalizationOrchestrator,
    BookFinalizationJobHandler,
    BookReviewReaderService,
    BookGenerationRecoveryService,
  ],
  exports: [BookProjectService, BookProjectRepository, MongooseModule],
})
export class BookProjectModule {}
