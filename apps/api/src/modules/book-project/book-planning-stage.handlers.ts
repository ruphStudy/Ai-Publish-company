import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Types } from 'mongoose';
import { BookPlanningArtifactRepository } from './book-planning-artifact.repository';
import { BookPlanningAiProvider } from './book-planning-ai.provider';
import { BookPlanningPromptBuilder } from './book-planning-prompt.builder';
import { BookPlanningContext, BookPlanningStageHandler, BookPlanningStageResult } from './book-planning.types';
import { GenerationRequestStage } from './entities/generation-request.entity';

abstract class AiPlanningStageHandler implements BookPlanningStageHandler {
  abstract readonly stage: GenerationRequestStage;
  abstract readonly sequence: number;
  abstract readonly promptTemplateKey: string;

  constructor(
    protected readonly artifacts: BookPlanningArtifactRepository,
    protected readonly prompts: BookPlanningPromptBuilder,
    protected readonly ai: BookPlanningAiProvider,
  ) {}

  async handle(context: BookPlanningContext, inputReferenceIds: string[]): Promise<BookPlanningStageResult> {
    const output = await this.ai.generateJson(this.prompts.build(this.stage, context, { inputReferenceIds }), { stage: this.stage, attempt: context.attempt });
    this.validate(output);
    return this.persist(context, output);
  }

  protected bookId(context: BookPlanningContext) {
    return new Types.ObjectId(context.bookId);
  }

  protected requestId(context: BookPlanningContext) {
    return new Types.ObjectId(context.generationRequestId);
  }

  protected array(value: unknown): Array<Record<string, unknown>> {
    return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item)) : [];
  }

  protected requiredString(output: Record<string, unknown>, key: string) {
    if (typeof output[key] !== 'string' || !String(output[key]).trim()) {
      throw new ServiceUnavailableException(`Planning output missing ${key}`);
    }
  }

  protected abstract validate(output: Record<string, unknown>): void;
  protected abstract persist(context: BookPlanningContext, output: Record<string, unknown>): Promise<BookPlanningStageResult>;
}

@Injectable()
export class ResearchStageHandler extends AiPlanningStageHandler {
  readonly stage = GenerationRequestStage.RESEARCH;
  readonly sequence = 1;
  readonly promptTemplateKey = 'book-planning.research';

  constructor(
    artifacts: BookPlanningArtifactRepository,
    prompts: BookPlanningPromptBuilder,
    ai: BookPlanningAiProvider,
  ) {
    super(artifacts, prompts, ai);
  }

  protected validate(output: Record<string, unknown>) {
    this.requiredString(output, 'normalizedTopic');
    this.requiredString(output, 'primarySubject');
    if (!Array.isArray(output.targetReaderProblems) || !Array.isArray(output.readerGoals)) {
      throw new ServiceUnavailableException('Research output is incomplete');
    }
  }

  protected async persist(context: BookPlanningContext, output: Record<string, unknown>) {
    const references = await this.artifacts.saveResearchReferences(this.bookId(context), this.requestId(context), this.array(output.references));
    const result = await this.artifacts.saveResearchResult(this.bookId(context), this.requestId(context), {
      ...output,
      references: references.map((reference) => String(reference._id)),
    });
    return { outputReferenceId: String(result._id), output, childReferenceIds: references.map((reference) => String(reference._id)) };
  }
}

@Injectable()
export class KnowledgeSynthesisStageHandler extends AiPlanningStageHandler {
  readonly stage = GenerationRequestStage.KNOWLEDGE_SYNTHESIS;
  readonly sequence = 2;
  readonly promptTemplateKey = 'book-planning.knowledge-synthesis';

  constructor(
    artifacts: BookPlanningArtifactRepository,
    prompts: BookPlanningPromptBuilder,
    ai: BookPlanningAiProvider,
  ) {
    super(artifacts, prompts, ai);
  }

  protected validate(output: Record<string, unknown>) {
    this.requiredString(output, 'coreKnowledgeSummary');
    if (!this.array(output.items).length) throw new ServiceUnavailableException('Knowledge synthesis output has no items');
  }

  protected async persist(context: BookPlanningContext, output: Record<string, unknown>) {
    const items = await this.artifacts.saveKnowledgeItems(this.bookId(context), this.requestId(context), this.array(output.items));
    const base = await this.artifacts.saveKnowledgeBase(this.bookId(context), this.requestId(context), {
      ...output,
      itemReferenceIds: items.map((item) => String(item._id)),
    });
    return { outputReferenceId: String(base._id), output, childReferenceIds: items.map((item) => String(item._id)) };
  }
}

@Injectable()
export class BookStrategyStageHandler extends AiPlanningStageHandler {
  readonly stage = GenerationRequestStage.BOOK_STRATEGY;
  readonly sequence = 3;
  readonly promptTemplateKey = 'book-planning.book-strategy';

  constructor(
    artifacts: BookPlanningArtifactRepository,
    prompts: BookPlanningPromptBuilder,
    ai: BookPlanningAiProvider,
  ) {
    super(artifacts, prompts, ai);
  }

  protected validate(output: Record<string, unknown>) {
    this.requiredString(output, 'originalTitle');
    this.requiredString(output, 'refinedTitle');
    this.requiredString(output, 'bookPromise');
    const chapterCount = Number(output.estimatedChapterCount);
    if (!Number.isFinite(chapterCount) || chapterCount < contextlessMinChapters()) throw new ServiceUnavailableException('Invalid estimated chapter count');
  }

  protected async persist(context: BookPlanningContext, output: Record<string, unknown>) {
    const plan = await this.artifacts.saveStrategy(this.bookId(context), this.requestId(context), {
      ...output,
      originalTitle: output.originalTitle || context.bookTitle,
      lengthProfile: context.lengthProfile,
    });
    return { outputReferenceId: String(plan._id), output };
  }
}

@Injectable()
export class BookBlueprintStageHandler extends AiPlanningStageHandler {
  readonly stage = GenerationRequestStage.BOOK_BLUEPRINT;
  readonly sequence = 4;
  readonly promptTemplateKey = 'book-planning.book-blueprint';

  constructor(
    artifacts: BookPlanningArtifactRepository,
    prompts: BookPlanningPromptBuilder,
    ai: BookPlanningAiProvider,
  ) {
    super(artifacts, prompts, ai);
  }

  protected validate(output: Record<string, unknown>) {
    this.requiredString(output, 'bookPromise');
    this.requiredString(output, 'openingStrategy');
    if (!output.frontMatterPlan || !output.backMatterPlan) throw new ServiceUnavailableException('Blueprint output missing matter plans');
  }

  protected async persist(context: BookPlanningContext, output: Record<string, unknown>) {
    const plan = await this.artifacts.saveBlueprint(this.bookId(context), this.requestId(context), output);
    return { outputReferenceId: String(plan._id), output };
  }
}

@Injectable()
export class OutlineStageHandler extends AiPlanningStageHandler {
  readonly stage = GenerationRequestStage.OUTLINE;
  readonly sequence = 5;
  readonly promptTemplateKey = 'book-planning.outline';

  constructor(
    artifacts: BookPlanningArtifactRepository,
    prompts: BookPlanningPromptBuilder,
    ai: BookPlanningAiProvider,
  ) {
    super(artifacts, prompts, ai);
  }

  protected validate(output: Record<string, unknown>) {
    const nodes = this.array(output.nodes);
    if (!nodes.length) throw new ServiceUnavailableException('Outline output has no nodes');
    const total = nodes.reduce((sum, node) => sum + Number(node.targetWordCount ?? 0), 0);
    if (!Number.isFinite(total) || total <= 0) throw new ServiceUnavailableException('Outline output has invalid word count');
  }

  protected async persist(context: BookPlanningContext, output: Record<string, unknown>) {
    const nodes = await this.artifacts.saveOutlineNodes(this.bookId(context), this.requestId(context), this.array(output.nodes));
    const outline = await this.artifacts.saveOutline(this.bookId(context), this.requestId(context), {
      ...output,
      nodeReferenceIds: nodes.map((node) => String(node._id)),
    });
    return { outputReferenceId: String(outline._id), output, childReferenceIds: nodes.map((node) => String(node._id)) };
  }
}

@Injectable()
export class ChapterPlanningStageHandler extends AiPlanningStageHandler {
  readonly stage = GenerationRequestStage.CHAPTER_PLANNING;
  readonly sequence = 6;
  readonly promptTemplateKey = 'book-planning.chapter-planning';

  constructor(
    artifacts: BookPlanningArtifactRepository,
    prompts: BookPlanningPromptBuilder,
    ai: BookPlanningAiProvider,
  ) {
    super(artifacts, prompts, ai);
  }

  protected validate(output: Record<string, unknown>) {
    const chapters = this.array(output.chapters);
    if (!chapters.length) throw new ServiceUnavailableException('Chapter planning output has no chapters');
    const numbers = new Set(chapters.map((chapter) => Number(chapter.chapterNumber)));
    if (numbers.size !== chapters.length) throw new ServiceUnavailableException('Duplicate chapter numbers');
  }

  protected async persist(context: BookPlanningContext, output: Record<string, unknown>) {
    const chapters = await this.artifacts.saveChapterPlans(this.bookId(context), this.requestId(context), this.array(output.chapters));
    return { outputReferenceId: chapters.at(-1) ? String(chapters.at(-1)?._id) : '', output, childReferenceIds: chapters.map((chapter) => String(chapter._id)) };
  }
}

function contextlessMinChapters() {
  return 1;
}

export const BOOK_PLANNING_STAGE_HANDLERS = [
  ResearchStageHandler,
  KnowledgeSynthesisStageHandler,
  BookStrategyStageHandler,
  BookBlueprintStageHandler,
  OutlineStageHandler,
  ChapterPlanningStageHandler,
];
