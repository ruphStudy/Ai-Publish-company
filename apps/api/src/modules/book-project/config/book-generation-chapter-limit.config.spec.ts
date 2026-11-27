import {
  effectiveChapterLimit,
  resolveBookGenerationMaxChapters,
  selectGenerationChapters,
  shouldGenerateChapter,
  testLimitedCompletionMetadata,
} from './book-generation-chapter-limit.config';

describe('development generation chapter limit', () => {
  const plans = ['chapter-1', 'chapter-2', 'chapter-3'];

  it('generates every planned chapter when unset', () => {
    const limit = resolveBookGenerationMaxChapters({ NODE_ENV: 'development', BOOK_GENERATION_MAX_CHAPTERS: '' });
    expect(selectGenerationChapters(plans, limit)).toEqual({ chapters: plans, isTestLimited: false, maxChaptersLimit: null });
  });

  it('generates only the first configured chapter', () => {
    const limit = resolveBookGenerationMaxChapters({ NODE_ENV: 'development', BOOK_GENERATION_MAX_CHAPTERS: '1' });
    expect(selectGenerationChapters(plans, limit)).toEqual({ chapters: ['chapter-1'], isTestLimited: true, maxChaptersLimit: 1 });
  });

  it('uses the persisted limit when resuming', () => {
    const previous = process.env.BOOK_GENERATION_MAX_CHAPTERS;
    process.env.BOOK_GENERATION_MAX_CHAPTERS = '2';
    try {
      expect(effectiveChapterLimit(1, true)).toBe(1);
    } finally {
      if (previous === undefined) delete process.env.BOOK_GENERATION_MAX_CHAPTERS;
      else process.env.BOOK_GENERATION_MAX_CHAPTERS = previous;
    }
  });

  it('does not regenerate an accepted persisted chapter', () => {
    expect(shouldGenerateChapter({ reviewStatus: 'PASSED' })).toBe(false);
    expect(shouldGenerateChapter(null)).toBe(true);
  });

  it('never marks a test-limited output publish-ready', () => {
    expect(testLimitedCompletionMetadata(true)).toEqual({ completenessStatus: 'INCOMPLETE_TEST_BOOK', publishReady: false });
  });

  it.each(['0', '-1', '1.5', 'invalid'])('rejects invalid value %s', (value) => {
    expect(() => resolveBookGenerationMaxChapters({ NODE_ENV: 'development', BOOK_GENERATION_MAX_CHAPTERS: value })).toThrow('positive integer');
  });

  it('does not apply a configured limit in production', () => {
    expect(resolveBookGenerationMaxChapters({ NODE_ENV: 'production', BOOK_GENERATION_MAX_CHAPTERS: '1' })).toBeNull();
  });
});
