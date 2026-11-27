import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'crypto';
import { Model, Types } from 'mongoose';
import {
  BookBlueprintPlan,
  BookGenerationStage,
  BookGenerationStageStatus,
  BookGenerationUnitType,
  BookOutlineNode,
  BookOutlinePlan,
  BookStrategyPlan,
  ChapterPlan,
  KnowledgeBase,
  KnowledgeItem,
  ResearchReference,
  ResearchResult,
} from './entities/book-generation-artifacts.entity';
import { GenerationRequestStage } from './entities/generation-request.entity';
import { classifyBookGenerationError, nextGenerationRetryAt } from './config/book-generation-reliability.config';
import { withMongoPersistenceRetry } from '../../core/platform/mongodb-persistence-retry';

interface SaveArtifactInput {
  model: Model<any>;
  bookId: Types.ObjectId;
  generationRequestId: Types.ObjectId;
  artifactKey: string;
  data: Record<string, unknown>;
  sourceReferenceIds?: string[];
  version?: number;
}

@Injectable()
export class BookPlanningArtifactRepository {
  constructor(
    @InjectModel(BookGenerationStage.name) private readonly stages: Model<BookGenerationStage>,
    @InjectModel(ResearchResult.name) private readonly researchResults: Model<ResearchResult>,
    @InjectModel(ResearchReference.name) private readonly researchReferences: Model<ResearchReference>,
    @InjectModel(KnowledgeBase.name) private readonly knowledgeBases: Model<KnowledgeBase>,
    @InjectModel(KnowledgeItem.name) private readonly knowledgeItems: Model<KnowledgeItem>,
    @InjectModel(BookStrategyPlan.name) private readonly strategies: Model<BookStrategyPlan>,
    @InjectModel(BookBlueprintPlan.name) private readonly blueprints: Model<BookBlueprintPlan>,
    @InjectModel(BookOutlinePlan.name) private readonly outlines: Model<BookOutlinePlan>,
    @InjectModel(BookOutlineNode.name) private readonly outlineNodes: Model<BookOutlineNode>,
    @InjectModel(ChapterPlan.name) private readonly chapterPlans: Model<ChapterPlan>,
  ) {}

  async beginStage(input: { bookId: Types.ObjectId; generationRequestId: Types.ObjectId; stage: GenerationRequestStage; sequence: number; promptTemplateKey: string; promptVersion: string; provider: string; model: string; generationParameters: Record<string, unknown>; inputReferenceIds: string[] }) {
    const executionKey = this.executionKey(input.generationRequestId, input.stage);
    const inputFingerprint = this.fingerprint({
      stage: input.stage,
      promptTemplateKey: input.promptTemplateKey,
      promptVersion: input.promptVersion,
      inputReferenceIds: input.inputReferenceIds,
      generationParameters: input.generationParameters,
    });
    return this.stages.findOneAndUpdate(
      { generationRequestId: input.generationRequestId, stage: input.stage, stageVersion: 1 },
      {
        $setOnInsert: {
          bookId: input.bookId,
          generationRequestId: input.generationRequestId,
          stage: input.stage,
          unitType: BookGenerationUnitType.PLANNING_STAGE,
          executionKey,
          stageVersion: 1,
          sequence: input.sequence,
          promptTemplateKey: input.promptTemplateKey,
          promptVersion: input.promptVersion,
        },
        $set: {
          status: BookGenerationStageStatus.RUNNING,
          inputReferenceIds: input.inputReferenceIds,
          inputFingerprint,
          provider: input.provider,
          model: input.model,
          generationParameters: input.generationParameters,
          startedAt: new Date(),
          heartbeatAt: new Date(),
          nextRetryAt: null,
          failedAt: null,
          lastErrorCode: null,
          lastErrorSummary: null,
        },
        $inc: { attemptCount: 1 },
      },
      { upsert: true, new: true },
    ).exec();
  }

  async completeStage(generationRequestId: Types.ObjectId, stage: GenerationRequestStage, outputReferenceId: string) {
    try {
      await withMongoPersistenceRetry({ operation: 'planning.completeStage', generationRequestId: String(generationRequestId), stage }, () => this.stages.updateOne(
        { generationRequestId, stage, stageVersion: 1 },
        { $set: { status: BookGenerationStageStatus.COMPLETED, outputReferenceId, outputFingerprint: this.fingerprint({ outputReferenceId }), artifactChecksum: this.fingerprint({ generationRequestId: String(generationRequestId), stage, outputReferenceId }), completedAt: new Date(), heartbeatAt: new Date(), nextRetryAt: null } },
      ).exec());
    } catch (error) {
      throw new ServiceUnavailableException(`DATABASE_PERSISTENCE_FAILED: planning.completeStage: ${error instanceof Error ? error.message : 'unknown database error'}`);
    }
  }

  async failStage(generationRequestId: Types.ObjectId, stage: GenerationRequestStage, error: unknown, terminal = false, attempt = 1) {
    const classified = classifyBookGenerationError(error);
    await this.stages.updateOne(
      { generationRequestId, stage, stageVersion: 1 },
      {
        $set: {
          status: terminal || !classified.retryable ? BookGenerationStageStatus.FAILED_FINAL : BookGenerationStageStatus.FAILED_RETRYABLE,
          failedAt: new Date(),
          heartbeatAt: new Date(),
          nextRetryAt: terminal || !classified.retryable ? null : nextGenerationRetryAt(attempt),
          lastErrorCode: classified.code,
          lastErrorSummary: classified.summary,
        },
      },
    );
  }

  completedStage(generationRequestId: Types.ObjectId, stage: GenerationRequestStage) {
    return this.stages.findOne({ generationRequestId, stage, stageVersion: 1, status: BookGenerationStageStatus.COMPLETED }).lean();
  }

  async heartbeat(generationRequestId: Types.ObjectId, stage: GenerationRequestStage) {
    await this.stages.updateOne(
      { generationRequestId, stage, stageVersion: 1, status: BookGenerationStageStatus.RUNNING },
      { $set: { heartbeatAt: new Date() } },
    ).exec();
  }

  async saveResearchResult(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, data: Record<string, unknown>) {
    return this.saveArtifact({ model: this.researchResults, bookId, generationRequestId, artifactKey: 'research-result', data });
  }

  async saveResearchReferences(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, references: Array<Record<string, unknown>>) {
    const docs = [];
    for (const [index, reference] of references.entries()) {
      docs.push(await this.saveArtifact({ model: this.researchReferences, bookId, generationRequestId, artifactKey: `research-reference-${index + 1}`, data: { ...reference, accessedAt: new Date().toISOString() } }));
    }
    return docs;
  }

  private executionKey(generationRequestId: Types.ObjectId, stage: GenerationRequestStage) {
    return `planning:${generationRequestId.toString()}:${stage}:v1`;
  }

  private fingerprint(value: unknown) {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
  }

  async saveKnowledgeBase(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, data: Record<string, unknown>) {
    return this.saveArtifact({ model: this.knowledgeBases, bookId, generationRequestId, artifactKey: 'knowledge-base', data });
  }

  async saveKnowledgeItems(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, items: Array<Record<string, unknown>>) {
    const docs = [];
    for (const item of items) {
      docs.push(await this.saveArtifact({ model: this.knowledgeItems, bookId, generationRequestId, artifactKey: String(item.key ?? `knowledge-${docs.length + 1}`), data: item, sourceReferenceIds: Array.isArray(item.sourceReferenceIds) ? item.sourceReferenceIds.filter((value): value is string => typeof value === 'string') : [] }));
    }
    return docs;
  }

  async saveStrategy(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, data: Record<string, unknown>) {
    return this.saveArtifact({ model: this.strategies, bookId, generationRequestId, artifactKey: 'book-strategy', data });
  }

  async saveBlueprint(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, data: Record<string, unknown>) {
    return this.saveArtifact({ model: this.blueprints, bookId, generationRequestId, artifactKey: 'book-blueprint', data });
  }

  async saveOutline(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, data: Record<string, unknown>) {
    return this.saveArtifact({ model: this.outlines, bookId, generationRequestId, artifactKey: 'book-outline', data });
  }

  async saveOutlineNodes(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, nodes: Array<Record<string, unknown>>) {
    const docs = [];
    for (const node of nodes) {
      docs.push(await this.saveArtifact({ model: this.outlineNodes, bookId, generationRequestId, artifactKey: String(node.key ?? `outline-node-${docs.length + 1}`), data: node, sourceReferenceIds: Array.isArray(node.researchReferenceIds) ? node.researchReferenceIds.filter((value): value is string => typeof value === 'string') : [] }));
    }
    return docs;
  }

  async saveChapterPlans(bookId: Types.ObjectId, generationRequestId: Types.ObjectId, chapters: Array<Record<string, unknown>>) {
    const docs = [];
    for (const chapter of chapters) {
      docs.push(await this.saveArtifact({ model: this.chapterPlans, bookId, generationRequestId, artifactKey: String(chapter.stableChapterKey ?? `chapter-${chapter.chapterNumber ?? docs.length + 1}`), data: { ...chapter, generationStatus: 'PLANNED' }, sourceReferenceIds: Array.isArray(chapter.requiredSourceReferenceIds) ? chapter.requiredSourceReferenceIds.filter((value): value is string => typeof value === 'string') : [] }));
    }
    return docs;
  }

  countChapterPlans(generationRequestId: Types.ObjectId) {
    return this.chapterPlans.countDocuments({ generationRequestId, isDeleted: { $ne: true } }).exec();
  }

  private async saveArtifact(input: SaveArtifactInput) {
    let doc;
    try {
      doc = await withMongoPersistenceRetry({ operation: `planning.saveArtifact.${input.artifactKey}`, generationRequestId: String(input.generationRequestId) }, () => input.model.findOneAndUpdate(
        { generationRequestId: input.generationRequestId, artifactKey: input.artifactKey, version: input.version ?? 1 },
        {
          $setOnInsert: {
            bookId: input.bookId,
            generationRequestId: input.generationRequestId,
            artifactKey: input.artifactKey,
            version: input.version ?? 1,
            data: input.data,
            sourceReferenceIds: input.sourceReferenceIds ?? [],
            isDeleted: false,
          },
        },
        { upsert: true, new: true },
      ).exec());
    } catch (error) {
      throw new ServiceUnavailableException(`DATABASE_PERSISTENCE_FAILED: planning.saveArtifact.${input.artifactKey}: ${error instanceof Error ? error.message : 'unknown database error'}`);
    }
    if (!doc) throw new ServiceUnavailableException('Unable to persist planning artifact');
    return doc;
  }
}
