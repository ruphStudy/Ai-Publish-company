import { ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { BookChapterGenerationService } from './book-chapter-generation.service';
import { ChapterReviewDecision, normalizeChapterReview } from './chapter-review-decision';
import { StructuredChapterValidationError } from './structured-chapter.validator';

describe('chapter self-review decisions', () => {
  it.each([
    ['PASS', ChapterReviewDecision.ACCEPT], ['PASSED', ChapterReviewDecision.ACCEPT], ['APPROVED', ChapterReviewDecision.ACCEPT],
    ['ACCEPTED', ChapterReviewDecision.ACCEPT], ['OK', ChapterReviewDecision.ACCEPT], ['CORRECT', ChapterReviewDecision.REVISE],
    ['NEEDS_REVISION', ChapterReviewDecision.REVISE], ['REWRITE', ChapterReviewDecision.REGENERATE], ['REJECT', ChapterReviewDecision.REGENERATE],
  ])('normalizes %s to %s', (input, expected) => expect(normalizeChapterReview({ decision: input }).decision).toBe(expected));

  it('preserves a score of zero and rejects malformed decisions', () => {
    expect(normalizeChapterReview({ decision: 'ACCEPT', score: 0 }).score).toBe(0);
    expect(() => normalizeChapterReview({ decision: 'maybe', score: 90 })).toThrow('CHAPTER_REVIEW_MALFORMED_RESPONSE');
  });
});

describe('BookChapterGenerationService quality loop', () => {
  const input = {
    bookId: new Types.ObjectId(), generationRequestId: new Types.ObjectId(), chapterPlanId: new Types.ObjectId(),
    chapterPlan: { artifactKey: 'chapter-1', data: { stableChapterKey: 'chapter-1', chapterNumber: 1, title: 'Chapter One' } },
    planningContext: {}, previousChapter: null,
  };
  const chapter = (marker: string) => ({ chapterKey: 'chapter-1', chapterNumber: 1, title: 'Chapter One', marker, chapterSummary: 'Summary', transitionToNextChapter: 'Next', estimatedWordCount: 10, actualWordCount: 10, contentBlocks: [{ id: marker, type: 'example', content: marker, metadata: {}, order: 1, purpose: 'hook', audienceLevel: 'all' }, { id: `${marker}-end`, type: 'chapter_summary', content: 'Summary', metadata: {}, order: 2, purpose: 'end', audienceLevel: 'all' }] });

  function setup(responses: Array<Record<string, unknown> | Error>, persisted: Record<string, unknown> | null = null) {
    const repository = {
      chapterForReview: jest.fn().mockResolvedValue(persisted), saveReaderExperiencePlan: jest.fn(), markGenerating: jest.fn(),
      persistGenerated: jest.fn(), markReviewing: jest.fn(), persistReviewTransition: jest.fn(), markStructuredRepair: jest.fn(),
      markStructuredRepairFailed: jest.fn(),
    };
    const ai = { generateJson: jest.fn(), providerKey: jest.fn(() => 'mock'), model: jest.fn(() => 'mock-model') };
    for (const response of responses) response instanceof Error ? ai.generateJson.mockRejectedValueOnce(response) : ai.generateJson.mockResolvedValueOnce(response);
    const prompts = { chapter: jest.fn(() => 'GENERATE'), review: jest.fn(({ chapter: value }) => `REVIEW:${String(value.marker)}`), correction: jest.fn(() => 'REVISION') };
    const readerExperience = { plan: jest.fn(() => ({ publishingProfile: 'technical', openingHookType: 'example', orderedBlockSequence: ['example', 'chapter_summary'], storyPlacements: [], examples: [], visualIntents: [], reflectionOrExercisePlacement: null, chapterEnding: 'chapter_summary', retentionElements: ['chapter_summary'] })) };
    const profiles = { get: jest.fn(() => ({ key: 'technical' })) };
    const validator = { normalize: jest.fn((value) => value) };
    const service = new BookChapterGenerationService(repository as never, ai as never, prompts as never, readerExperience as never, profiles as never, validator as never);
    return { service, repository, ai, prompts };
  }

  it('ACCEPT persists completion and advances', async () => {
    const context = setup([chapter('generated'), { decision: 'ACCEPT', score: 92 }]);
    await expect(context.service.generateReviewedChapter(input)).resolves.toMatchObject({ chapterKey: 'chapter-1' });
    expect(context.repository.persistReviewTransition).toHaveBeenLastCalledWith(expect.objectContaining({ decision: ChapterReviewDecision.ACCEPT, score: 92, nextAction: 'ACCEPT' }));
  });

  it('REVISE corrects content before reviewing the revision', async () => {
    const context = setup([chapter('generated'), { decision: 'REVISE', score: 70 }, chapter('revised'), { decision: 'ACCEPT', score: 90 }]);
    await context.service.generateReviewedChapter(input);
    expect(context.prompts.correction).toHaveBeenCalledTimes(1);
    expect(context.prompts.review.mock.calls.map((call) => call[0].chapter.marker)).toEqual(['generated', 'revised']);
    expect(context.repository.persistGenerated).toHaveBeenLastCalledWith(expect.objectContaining({ content: expect.objectContaining({ marker: 'revised' }), contentVersion: 2, contentHash: expect.any(String) }));
    expect(context.repository.persistReviewTransition).toHaveBeenNthCalledWith(1, expect.objectContaining({ revisionAttemptCount: 1, regenerationAttemptCount: 0 }));
  });

  it('REGENERATE generates new content before another review', async () => {
    const context = setup([chapter('generated'), { decision: 'REGENERATE', score: 45 }, chapter('regenerated'), { decision: 'ACCEPT', score: 91 }]);
    await context.service.generateReviewedChapter(input);
    expect(context.prompts.chapter).toHaveBeenCalledTimes(2);
    expect(context.prompts.review.mock.calls.map((call) => call[0].chapter.marker)).toEqual(['generated', 'regenerated']);
    expect(context.repository.persistReviewTransition).toHaveBeenNthCalledWith(1, expect.objectContaining({ revisionAttemptCount: 0, regenerationAttemptCount: 1 }));
  });

  it('blocks repeated review of unchanged revised content', async () => {
    const context = setup([chapter('same'), { decision: 'REVISE', score: 60 }, chapter('same')]);
    await expect(context.service.generateReviewedChapter(input)).rejects.toThrow('CHAPTER_STATE_TRANSITION_ERROR');
    expect(context.prompts.review).toHaveBeenCalledTimes(1);
  });

  it('repairs a repairable structured response once before self review', async () => {
    const context = setup([chapter('invalid'), chapter('repaired'), { decision: 'ACCEPT', score: 90 }]);
    const validation = new StructuredChapterValidationError([{ blockId: 'bad', blockType: 'paragraph', fieldPath: 'contentBlocks[0].content', reason: 'required', repairable: true }]);
    const normalize = (context.service as unknown as { structuredValidator: { normalize: jest.Mock } }).structuredValidator.normalize;
    normalize.mockImplementationOnce(() => { throw validation; }).mockImplementation((value: unknown) => value);
    await context.service.generateReviewedChapter(input);
    expect(context.repository.markStructuredRepair).toHaveBeenCalledWith(input.generationRequestId, 'chapter-1', 1, expect.any(String), expect.any(Object), expect.any(Array), 'GENERATE');
    expect(context.ai.generateJson).toHaveBeenCalledTimes(3);
    expect(context.prompts.review.mock.calls[0][0].chapter.marker).toBe('repaired');
  });

  it('returns structured validation failure when one repair remains invalid', async () => {
    const context = setup([chapter('invalid'), chapter('still-invalid')]);
    const validation = new StructuredChapterValidationError([{ blockId: 'bad', blockType: 'paragraph', fieldPath: 'contentBlocks[0].content', reason: 'required', repairable: true }]);
    const normalize = (context.service as unknown as { structuredValidator: { normalize: jest.Mock } }).structuredValidator.normalize;
    normalize.mockImplementation(() => { throw validation; });
    await expect(context.service.generateReviewedChapter(input)).rejects.toThrow('STRUCTURED_CHAPTER_VALIDATION_FAILED');
    expect(context.ai.generateJson).toHaveBeenCalledTimes(2);
    expect(context.repository.markStructuredRepairFailed).toHaveBeenCalledTimes(1);
  });

  it('fails malformed review decisions safely', async () => {
    const context = setup([chapter('generated'), { decision: 'UNKNOWN', score: 80 }]);
    await expect(context.service.generateReviewedChapter(input)).rejects.toThrow('CHAPTER_REVIEW_MALFORMED_RESPONSE');
    expect(context.repository.persistReviewTransition).toHaveBeenCalledWith(expect.objectContaining({ decision: ChapterReviewDecision.FAIL, score: null, nextAction: 'FAIL_MALFORMED_REVIEW' }));
  });

  it('resumes a persisted REVISE transition with revision rather than unchanged review', async () => {
    const content = { ...chapter('old'), continuity: { chapterKey: 'chapter-1', chapterSummary: 'Summary', keyFactsIntroduced: [], terminologyIntroduced: [], unresolvedThreads: [], endingTransition: 'Next', entitiesOrExamplesRequiringConsistency: [] } };
    const hash = createHash('sha256').update(JSON.stringify({ chapterKey: content.chapterKey, chapterNumber: content.chapterNumber, title: content.title, contentBlocks: content.contentBlocks, chapterSummary: content.chapterSummary, transitionToNextChapter: content.transitionToNextChapter })).digest('hex');
    const persisted = { content, contentVersion: 1, contentHash: hash, reviewDecision: ChapterReviewDecision.REVISE, review: { decision: 'REVISE' }, selfReviewAttemptCount: 1, revisionAttemptCount: 1, regenerationAttemptCount: 0, reviewHistory: [{ contentHash: hash }] };
    const context = setup([chapter('revised'), { decision: 'ACCEPT', score: 88 }], persisted);
    await context.service.generateReviewedChapter(input);
    expect(context.prompts.correction).toHaveBeenCalledTimes(1);
    expect(context.prompts.chapter).not.toHaveBeenCalled();
    expect(context.prompts.review).toHaveBeenCalledTimes(1);
  });

  it('moves REVISION to SELF_REVIEW and reviews the persisted revised version', async () => {
    const substages: string[] = [];
    const context = setup([chapter('generated'), { decision: 'REVISE', score: 70 }, chapter('revised'), { decision: 'ACCEPT', score: 90 }]);
    await context.service.generateReviewedChapter({ ...input, substage: async (stage) => { substages.push(stage); } });
    const revisionIndex = substages.indexOf('REVISION');
    expect(revisionIndex).toBeGreaterThan(-1);
    expect(substages[revisionIndex + 1]).toBe('PERSIST');
    expect(substages[revisionIndex + 2]).toBe('SELF_REVIEW');
    expect(context.repository.persistGenerated).toHaveBeenLastCalledWith(expect.objectContaining({ contentVersion: 2, contentHash: expect.any(String) }));
  });

  it('preserves provider HTML/network failures as provider failures', async () => {
    const providerError = new ServiceUnavailableException('PROVIDER_REQUEST_FAILED: upstream returned HTML');
    const persisted = { content: chapter('existing'), contentVersion: 1, selfReviewAttemptCount: 0, revisionAttemptCount: 0, regenerationAttemptCount: 0, reviewHistory: [] };
    const context = setup([providerError], persisted);
    await expect(context.service.generateReviewedChapter(input)).rejects.toBe(providerError);
  });
});
