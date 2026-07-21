import { ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { OpenAiClientService } from '../../core/ai/openai-client.service';
import { aiWritingConfig } from '../ai-writing/config/ai-writing.config';
import {
  BookProject,
  BookProjectStage,
  BookProjectStatus,
} from './entities/book-project.entity';
import {
  GenerationRequest,
  GenerationRequestStage,
  GenerationRequestStatus,
} from './entities/generation-request.entity';
import {
  GenerationStageOutput,
  GenerationStageOutputStatus,
} from './entities/generation-stage-output.entity';

type GenerationJson = Record<string, unknown>;

interface ChapterPlan {
  chapterNumber: number;
  title: string;
  summary?: string;
}

interface GenerationOrchestratorRunInput {
  generationRequestId: string;
  projectId: string;
  executionId: string;
  checkpointData?: Record<string, unknown>;
  cancellationRequested: () => Promise<boolean>;
  checkpoint: (data: Record<string, unknown>, progress?: number) => Promise<void>;
}

const STAGES: GenerationRequestStage[] = [
  GenerationRequestStage.RESEARCH,
  GenerationRequestStage.KNOWLEDGE,
  GenerationRequestStage.BLUEPRINT,
  GenerationRequestStage.OUTLINE,
  GenerationRequestStage.CHAPTER_PLANNING,
  GenerationRequestStage.WRITING,
  GenerationRequestStage.QUALITY_REVIEW,
  GenerationRequestStage.PRODUCTION_READY,
];

const PROGRESS_BY_STAGE: Partial<Record<GenerationRequestStage, number>> = {
  [GenerationRequestStage.PREPARED]: 0,
  [GenerationRequestStage.RESEARCH]: Number(process.env.BOOK_GENERATION_PROGRESS_RESEARCH ?? 10),
  [GenerationRequestStage.KNOWLEDGE]: Number(process.env.BOOK_GENERATION_PROGRESS_KNOWLEDGE ?? 20),
  [GenerationRequestStage.BLUEPRINT]: Number(process.env.BOOK_GENERATION_PROGRESS_BLUEPRINT ?? 30),
  [GenerationRequestStage.OUTLINE]: Number(process.env.BOOK_GENERATION_PROGRESS_OUTLINE ?? 40),
  [GenerationRequestStage.CHAPTER_PLANNING]: Number(process.env.BOOK_GENERATION_PROGRESS_CHAPTER_PLANNING ?? 50),
  [GenerationRequestStage.WRITING]: Number(process.env.BOOK_GENERATION_PROGRESS_WRITING ?? 85),
  [GenerationRequestStage.QUALITY_REVIEW]: Number(process.env.BOOK_GENERATION_PROGRESS_QUALITY_REVIEW ?? 95),
  [GenerationRequestStage.PRODUCTION_READY]: Number(process.env.BOOK_GENERATION_PROGRESS_PRODUCTION_READY ?? 100),
};

@Injectable()
export class GenerationOrchestrator {
  constructor(
    @InjectModel(BookProject.name)
    private readonly bookProjectModel: Model<BookProject>,
    @InjectModel(GenerationRequest.name)
    private readonly generationRequestModel: Model<GenerationRequest>,
    @InjectModel(GenerationStageOutput.name)
    private readonly stageOutputModel: Model<GenerationStageOutput>,
    private readonly ai: OpenAiClientService,
  ) {}

  async run(input: GenerationOrchestratorRunInput): Promise<Record<string, unknown>> {
    const request = await this.generationRequestModel.findOne({
      _id: new Types.ObjectId(input.generationRequestId),
      projectId: new Types.ObjectId(input.projectId),
    });
    if (!request) throw new ServiceUnavailableException('Generation request not found');
    if (request.status === GenerationRequestStatus.CANCELLED) return { status: GenerationRequestStatus.CANCELLED };
    if (request.activeExecutionId && request.activeExecutionId !== input.executionId && this.isActive(request.status)) {
      throw new ConflictException('A generation job is already active for this book');
    }

    await this.markRunning(request, input.executionId);

    try {
      let previousOutputId = this.stringValue(input.checkpointData?.previousOutputId);

      for (const stage of STAGES) {
        if (await this.cancelIfRequested(request.id, input.cancellationRequested)) {
          return { status: GenerationRequestStatus.CANCELLED };
        }

        if (stage === GenerationRequestStage.WRITING) {
          previousOutputId = await this.runWritingStage(request, previousOutputId, input);
          const latest = await this.generationRequestModel.findById(request._id);
          if (latest?.status === GenerationRequestStatus.CANCELLED) {
            return { status: GenerationRequestStatus.CANCELLED };
          }
        } else {
          const existing = await this.findCompletedOutput(request.id, stage, 1);
          if (existing) {
            previousOutputId = String(existing._id);
            await this.markStageComplete(request.id, stage, PROGRESS_BY_STAGE[stage] ?? 0, input.checkpoint, previousOutputId);
            continue;
          }

          const output = await this.generateStageJson(stage, request, previousOutputId);
          const saved = await this.persistStageOutput(request, stage, 1, previousOutputId, output);
          previousOutputId = String(saved._id);
          await this.markStageComplete(request.id, stage, PROGRESS_BY_STAGE[stage] ?? 0, input.checkpoint, previousOutputId);
        }
      }

      await this.generationRequestModel.updateOne(
        { _id: request._id },
        {
          $set: {
            status: GenerationRequestStatus.COMPLETED,
            currentStage: GenerationRequestStage.PRODUCTION_READY,
            progress: 100,
            completedAt: new Date(),
            activeExecutionId: null,
            failedStage: null,
            lastError: null,
          },
        },
      );
      await this.bookProjectModel.updateOne(
        { _id: request.projectId },
        {
          $set: {
            status: BookProjectStatus.REVIEW_READY,
            currentStage: BookProjectStage.PRODUCTION_READY,
            progress: 100,
          },
        },
      );

      return { status: GenerationRequestStatus.COMPLETED, currentStage: GenerationRequestStage.PRODUCTION_READY, progress: 100 };
    } catch (error) {
      const latest = await this.generationRequestModel.findById(request._id);
      if (latest?.status === GenerationRequestStatus.CANCELLED) {
        throw error;
      }
      await this.markFailure(request, error);
      throw error;
    }
  }

  private isActive(status: GenerationRequestStatus): boolean {
    return [
      GenerationRequestStatus.QUEUED,
      GenerationRequestStatus.RUNNING,
      GenerationRequestStatus.RETRY_PENDING,
    ].includes(status);
  }

  private async markRunning(request: GenerationRequest, executionId: string): Promise<void> {
    await this.generationRequestModel.updateOne(
      { _id: request._id },
      {
        $set: {
          status: GenerationRequestStatus.RUNNING,
          activeExecutionId: executionId,
          startedAt: request.startedAt ?? new Date(),
          failedStage: null,
          lastError: null,
        },
      },
    );
    await this.bookProjectModel.updateOne(
      { _id: request.projectId },
      {
        $set: {
          status: BookProjectStatus.GENERATING,
          currentStage: BookProjectStage.RESEARCH,
          progress: Math.max(request.progress ?? 0, 0),
        },
      },
    );
  }

  private async cancelIfRequested(
    requestId: string,
    cancellationRequested: () => Promise<boolean>,
  ): Promise<boolean> {
    const request = await this.generationRequestModel.findById(requestId);
    if (request?.status === GenerationRequestStatus.CANCELLED || await cancellationRequested()) {
      await this.generationRequestModel.updateOne(
        { _id: new Types.ObjectId(requestId) },
        { $set: { status: GenerationRequestStatus.CANCELLED, cancelledAt: new Date(), activeExecutionId: null } },
      );
      return true;
    }
    return false;
  }

  private async markStageComplete(
    requestId: string,
    stage: GenerationRequestStage,
    progress: number,
    checkpoint: (data: Record<string, unknown>, progress?: number) => Promise<void>,
    previousOutputId?: string,
  ): Promise<void> {
    await this.generationRequestModel.updateOne(
      { _id: new Types.ObjectId(requestId) },
      { $set: { currentStage: stage, progress } },
    );
    const request = await this.generationRequestModel.findById(requestId);
    if (request) {
      await this.bookProjectModel.updateOne(
        { _id: request.projectId },
        { $set: { currentStage: stage as unknown as BookProjectStage, progress } },
      );
    }
    await checkpoint({ currentStage: stage, previousOutputId }, progress);
  }

  private async runWritingStage(
    request: GenerationRequest,
    previousOutputId: string | null,
    input: GenerationOrchestratorRunInput,
  ): Promise<string | null> {
    const planningOutput = await this.findCompletedOutput(request.id, GenerationRequestStage.CHAPTER_PLANNING, 1);
    const chapters = this.extractChapters(planningOutput?.output);
    await this.generationRequestModel.updateOne(
      { _id: request._id },
      { $set: { currentStage: GenerationRequestStage.WRITING, totalChapters: chapters.length } },
    );

    let lastOutputId = previousOutputId;
    for (const chapter of chapters) {
      if (await this.cancelIfRequested(request.id, input.cancellationRequested)) {
        return lastOutputId;
      }
      const existing = await this.findCompletedOutput(request.id, GenerationRequestStage.WRITING, chapter.chapterNumber);
      if (existing) {
        lastOutputId = String(existing._id);
      } else {
        const output = await this.generateChapterJson(request, chapter);
        const saved = await this.persistStageOutput(
          request,
          GenerationRequestStage.WRITING,
          chapter.chapterNumber,
          planningOutput ? String(planningOutput._id) : null,
          output,
        );
        lastOutputId = String(saved._id);
      }

      const completedChapters = await this.stageOutputModel.countDocuments({
        generationRequestId: request._id,
        stage: GenerationRequestStage.WRITING,
        isDeleted: { $ne: true },
      });
      await this.generationRequestModel.updateOne(
        { _id: request._id },
        { $set: { completedChapters, progress: PROGRESS_BY_STAGE.WRITING ?? 85 } },
      );
      await this.bookProjectModel.updateOne(
        { _id: request.projectId },
        { $set: { currentStage: BookProjectStage.WRITING, progress: PROGRESS_BY_STAGE.WRITING ?? 85 } },
      );
      await input.checkpoint(
        { currentStage: GenerationRequestStage.WRITING, completedChapters, totalChapters: chapters.length, previousOutputId: lastOutputId },
        PROGRESS_BY_STAGE.WRITING ?? 85,
      );
    }

    return lastOutputId;
  }

  private async generateStageJson(
    stage: GenerationRequestStage,
    request: GenerationRequest,
    previousOutputId: string | null,
  ): Promise<GenerationJson> {
    const prompt = [
      'Return valid JSON only. Do not include markdown.',
      `Pipeline stage: ${stage}.`,
      `Book setup: ${JSON.stringify(request.bookSetup)}.`,
      `Category hierarchy: ${JSON.stringify(request.categoryHierarchy)}.`,
      `Previous output reference: ${previousOutputId ?? 'none'}.`,
      this.stageContract(stage),
    ].join('\n');
    return this.parseProviderJson(await this.callProvider(prompt, stage, (request.retryCount ?? 0) + 1), stage);
  }

  private async generateChapterJson(request: GenerationRequest, chapter: ChapterPlan): Promise<GenerationJson> {
    const prompt = [
      'Return valid JSON only. Do not include markdown.',
      'Write one chapter for the configured book. Preserve factual meaning, hierarchy, and author setup.',
      `Book setup: ${JSON.stringify(request.bookSetup)}.`,
      `Chapter: ${JSON.stringify(chapter)}.`,
      'JSON schema: {"chapterNumber":number,"title":string,"content":string,"wordCount":number,"sections":[{"title":string,"content":string}]}',
    ].join('\n');
    return this.parseProviderJson(await this.callProvider(prompt, GenerationRequestStage.WRITING, (request.retryCount ?? 0) + 1), GenerationRequestStage.WRITING);
  }

  private async callProvider(prompt: string, stage: GenerationRequestStage, attempt: number) {
    const timeoutMs = Math.max(
      this.numberConfig(process.env.BOOK_GENERATION_AI_TIMEOUT_MS, 1800000),
      this.numberConfig(process.env.OPENAI_REQUEST_TIMEOUT_MS, 1800000),
      1800000,
    );
    return this.ai.generate({
      prompt,
      model: this.modelForStage(stage),
      apiKey: aiWritingConfig.openai.apiKey,
      baseUrl: aiWritingConfig.openai.baseUrl,
      timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 1800000,
      stage,
      attempt,
    });
  }

  private modelForStage(stage: GenerationRequestStage) {
    const stageModelMap: Partial<Record<GenerationRequestStage, string | undefined>> = {
      [GenerationRequestStage.RESEARCH]: process.env.OPENAI_MODEL_RESEARCH,
      [GenerationRequestStage.KNOWLEDGE]: process.env.OPENAI_MODEL_KNOWLEDGE,
      [GenerationRequestStage.BLUEPRINT]: process.env.OPENAI_MODEL_BLUEPRINT,
      [GenerationRequestStage.OUTLINE]: process.env.OPENAI_MODEL_OUTLINE,
      [GenerationRequestStage.CHAPTER_PLANNING]: process.env.OPENAI_MODEL_CHAPTER_PLANNING,
      [GenerationRequestStage.WRITING]: process.env.OPENAI_MODEL_CHAPTER_WRITING,
      [GenerationRequestStage.QUALITY_REVIEW]: process.env.OPENAI_MODEL_FINALIZATION,
      [GenerationRequestStage.PRODUCTION_READY]: process.env.OPENAI_MODEL_FINAL_QUALITY,
    };
    return stageModelMap[stage] || process.env.BOOK_GENERATION_OPENAI_MODEL || process.env.OPENAI_MODEL_DEFAULT || aiWritingConfig.openai.model;
  }

  private numberConfig(value: string | undefined, fallback: number) {
    const parsed = Number(value ?? fallback);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }

  private parseProviderJson(response: Awaited<ReturnType<OpenAiClientService['generate']>>, stage: GenerationRequestStage): GenerationJson {
    try {
      const parsed = JSON.parse(response.content) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Provider output must be a JSON object');
      }
      return {
        ...(parsed as GenerationJson),
        providerMetadata: {
          provider: response.provider,
          model: response.model,
          usage: response.usage,
          estimatedCost: response.estimatedCost,
          requestId: response.requestId,
        },
      };
    } catch (error) {
      throw new ServiceUnavailableException(
        error instanceof Error
          ? `Malformed ${stage} provider output: ${error.message}`
          : `Malformed ${stage} provider output`,
      );
    }
  }

  private async persistStageOutput(
    request: GenerationRequest,
    stage: GenerationRequestStage,
    version: number,
    inputReference: string | null,
    output: GenerationJson,
  ): Promise<GenerationStageOutput> {
    const providerMetadata = output.providerMetadata as { provider?: unknown; model?: unknown } | undefined;
    const document = await this.stageOutputModel.findOneAndUpdate(
      { generationRequestId: request._id, stage, version },
      {
        $setOnInsert: {
          bookId: request.projectId,
          generationRequestId: request._id,
          stage,
          version,
          status: GenerationStageOutputStatus.COMPLETED,
          inputReference,
          output,
          provider: typeof providerMetadata?.provider === 'string' ? providerMetadata.provider : 'openai',
          model: typeof providerMetadata?.model === 'string' ? providerMetadata.model : process.env.BOOK_GENERATION_OPENAI_MODEL ?? aiWritingConfig.openai.model,
          isDeleted: false,
        },
      },
      { upsert: true, new: true },
    ).exec();
    if (!document) throw new ServiceUnavailableException(`Unable to persist ${stage} output`);
    return document;
  }

  private findCompletedOutput(
    requestId: string,
    stage: GenerationRequestStage,
    version: number,
  ): Promise<GenerationStageOutput | null> {
    return this.stageOutputModel.findOne({
      generationRequestId: new Types.ObjectId(requestId),
      stage,
      version,
      status: GenerationStageOutputStatus.COMPLETED,
    }).exec();
  }

  private extractChapters(output?: Record<string, unknown>): ChapterPlan[] {
    const source = Array.isArray(output?.chapters) ? output.chapters : [];
    const chapters = source
      .map((chapter, index): ChapterPlan | null => {
        if (!chapter || typeof chapter !== 'object') return null;
        const value = chapter as Record<string, unknown>;
        const chapterNumber = typeof value.chapterNumber === 'number'
          ? value.chapterNumber
          : typeof value.number === 'number'
            ? value.number
            : index + 1;
        const title = typeof value.title === 'string'
          ? value.title
          : typeof value.chapterTitle === 'string'
            ? value.chapterTitle
            : `Chapter ${chapterNumber}`;
        return {
          chapterNumber,
          title,
          summary: typeof value.summary === 'string' ? value.summary : undefined,
        };
      })
      .filter((chapter): chapter is ChapterPlan => Boolean(chapter));
    if (!chapters.length) {
      throw new ServiceUnavailableException('Chapter planning output did not include chapters');
    }
    return chapters;
  }

  private stageContract(stage: GenerationRequestStage): string {
    if (stage === GenerationRequestStage.CHAPTER_PLANNING) {
      return 'JSON schema: {"chapters":[{"chapterNumber":number,"title":string,"summary":string,"targetWordCount":number}],"totalChapters":number}';
    }
    return 'JSON schema: {"summary":string,"items":array,"confidence":number,"nextInputs":object}';
  }

  private async markFailure(request: GenerationRequest, error: unknown): Promise<void> {
    const retryCount = (request.retryCount ?? 0) + 1;
    const maxRetries = Number(process.env.BOOK_GENERATION_MAX_RETRIES ?? aiWritingConfig.retry.maxRetries);
    const deadLettered = retryCount >= maxRetries;
    const lastError = error instanceof Error ? error.message : 'Book generation failed';
    const failedStage = request.currentStage ?? GenerationRequestStage.PREPARED;

    await this.generationRequestModel.updateOne(
      { _id: request._id },
      {
        $set: {
          status: deadLettered ? GenerationRequestStatus.DEAD_LETTERED : GenerationRequestStatus.RETRY_PENDING,
          retryCount,
          failedStage,
          lastError: lastError.slice(0, 1000),
          activeExecutionId: null,
        },
      },
    );
    if (deadLettered) {
      await this.bookProjectModel.updateOne(
        { _id: request.projectId },
        { $set: { status: BookProjectStatus.GENERATION_FAILED } },
      );
    }
  }

  private stringValue(value: unknown): string | null {
    return typeof value === 'string' && value ? value : null;
  }
}
