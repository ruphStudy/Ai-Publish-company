import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Types } from 'mongoose';
import { BookWritingAiProvider } from './book-writing-ai.provider';
import { BookWritingPromptBuilder } from './book-writing-prompt.builder';
import { BookWritingRepository } from './book-writing.repository';
import { ChapterReviewStatus } from './entities/book-generation-artifacts.entity';

@Injectable()
export class BookChapterGenerationService {
  constructor(
    private readonly repository: BookWritingRepository,
    private readonly ai: BookWritingAiProvider,
    private readonly prompts: BookWritingPromptBuilder,
  ) {}

  async generateReviewedChapter(input: {
    bookId: Types.ObjectId;
    generationRequestId: Types.ObjectId;
    chapterPlan: { _id?: unknown; artifactKey?: unknown; data?: unknown };
    chapterPlanId: Types.ObjectId;
    planningContext: Record<string, unknown>;
    previousChapter: Record<string, unknown> | null;
  }) {
    const data = this.objectValue(input.chapterPlan.data);
    const chapterKey = String(data.stableChapterKey ?? input.chapterPlan.artifactKey);
    const chapterNumber = Number(data.chapterNumber);
    const title = String(data.title ?? `Chapter ${chapterNumber}`);
    if (!chapterKey || !Number.isFinite(chapterNumber) || chapterNumber < 1) {
      throw new ServiceUnavailableException('Invalid chapter plan');
    }

    const pendingReview = await this.repository.chapterForReview(input.generationRequestId, chapterKey);
    const chapter = pendingReview?.content && Object.keys(pendingReview.content).length
      ? pendingReview.content as Record<string, unknown>
      : await this.generateChapter(input, data, chapterKey, chapterNumber, title);

    await this.repository.markReviewing(input.generationRequestId, chapterKey);
    const review = await this.ai.generateJson(this.prompts.review({ chapterPlan: data, chapter }), { stage: `WRITING:${chapterKey}:SELF_REVIEW`, bookId: String(input.bookId), generationRequestId: String(input.generationRequestId), chapterKey });
    const passed = review.passed === true;
    const recoverable = review.recoverable === true;
    await this.repository.persistReviewed({
      generationRequestId: input.generationRequestId,
      chapterKey,
      review,
      reviewStatus: passed ? ChapterReviewStatus.PASSED : recoverable ? ChapterReviewStatus.RECOVERABLE : ChapterReviewStatus.FAILED,
    });
    if (!passed) {
      throw new ServiceUnavailableException(recoverable ? 'Chapter self review requested regeneration' : 'Chapter self review failed');
    }
    return { chapterKey, chapterNumber, title, chapter };
  }

  private async generateChapter(input: {
    bookId: Types.ObjectId;
    generationRequestId: Types.ObjectId;
    chapterPlanId: Types.ObjectId;
    planningContext: Record<string, unknown>;
    previousChapter: Record<string, unknown> | null;
  }, data: Record<string, unknown>, chapterKey: string, chapterNumber: number, title: string) {
    await this.repository.markGenerating({
      bookId: input.bookId,
      generationRequestId: input.generationRequestId,
      chapterPlanId: input.chapterPlanId,
      chapterKey,
      chapterNumber,
      title,
      provider: this.ai.providerKey(),
      model: this.ai.model('CHAPTER_WRITING'),
    });
    const chapter = await this.ai.generateJson(this.prompts.chapter({
      planningContext: input.planningContext,
      currentChapterPlan: data,
      previousChapterSummary: this.objectValue(input.previousChapter?.content).chapterSummary ?? null,
      previousChapterEnding: this.objectValue(input.previousChapter?.content).transitionToNextChapter ?? null,
      continuity: this.objectValue(input.previousChapter?.content).continuity ?? null,
    }), { stage: `WRITING:${chapterKey}:GENERATE`, bookId: String(input.bookId), generationRequestId: String(input.generationRequestId), chapterKey });
    this.validateChapter(chapter, chapterKey, chapterNumber);
    const continuity = {
      chapterKey,
      chapterSummary: chapter.chapterSummary,
      keyFactsIntroduced: this.arrayValue(chapter.keyFactsIntroduced),
      terminologyIntroduced: this.arrayValue(chapter.terminologyIntroduced),
      unresolvedThreads: this.arrayValue(chapter.unresolvedThreads),
      endingTransition: chapter.transitionToNextChapter,
      entitiesOrExamplesRequiringConsistency: this.arrayValue(chapter.entitiesOrExamplesRequiringConsistency),
    };
    await this.repository.persistGenerated({ generationRequestId: input.generationRequestId, chapterKey, content: { ...chapter, continuity }, provider: this.ai.providerKey(), model: this.ai.model('CHAPTER_WRITING') });
    return { ...chapter, continuity };
  }

  private validateChapter(chapter: Record<string, unknown>, chapterKey: string, chapterNumber: number) {
    if (typeof chapter.chapterKey !== 'string' || chapter.chapterKey !== chapterKey) throw new ServiceUnavailableException('Chapter output chapter key mismatch');
    if (Number(chapter.chapterNumber) !== chapterNumber) throw new ServiceUnavailableException('Chapter output chapter number mismatch');
    for (const key of ['title', 'introduction', 'body', 'chapterSummary', 'transitionToNextChapter']) {
      if (typeof chapter[key] !== 'string' || !String(chapter[key]).trim()) throw new ServiceUnavailableException(`Chapter output missing ${key}`);
    }
    if (!Array.isArray(chapter.sections) || !chapter.sections.length) throw new ServiceUnavailableException('Chapter output missing sections');
    if (!Number.isFinite(Number(chapter.actualWordCount)) || Number(chapter.actualWordCount) <= 0) throw new ServiceUnavailableException('Chapter output has invalid word count');
  }

  private objectValue(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  }

  private arrayValue(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
  }
}
