export interface ChapterLimitEnvironment {
  NODE_ENV?: string;
  BOOK_GENERATION_MAX_CHAPTERS?: string;
}

export function resolveBookGenerationMaxChapters(environment: ChapterLimitEnvironment = process.env): number | null {
  const raw = environment.BOOK_GENERATION_MAX_CHAPTERS;
  if (raw === undefined || raw.trim() === '') return null;
  if (!/^\d+$/.test(raw.trim())) throw new Error('BOOK_GENERATION_MAX_CHAPTERS must be a positive integer or empty');
  const limit = Number(raw);
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error('BOOK_GENERATION_MAX_CHAPTERS must be a positive integer or empty');
  if (environment.NODE_ENV === 'production') return null;
  return limit;
}

export function effectiveChapterLimit(storedLimit: number | null | undefined, isTestLimited: boolean | undefined): number | null {
  if (isTestLimited) {
    if (!Number.isSafeInteger(storedLimit) || Number(storedLimit) <= 0) throw new Error('Stored test chapter limit is invalid');
    return Number(storedLimit);
  }
  return resolveBookGenerationMaxChapters();
}

export function selectGenerationChapters<T>(chapters: readonly T[], limit: number | null): { chapters: T[]; isTestLimited: boolean; maxChaptersLimit: number | null } {
  const isTestLimited = limit !== null && limit < chapters.length;
  return {
    chapters: isTestLimited ? chapters.slice(0, limit) : [...chapters],
    isTestLimited,
    maxChaptersLimit: isTestLimited ? limit : null,
  };
}

export function shouldGenerateChapter(reviewedChapter: unknown): boolean {
  return reviewedChapter === null || reviewedChapter === undefined;
}

export function testLimitedCompletionMetadata(isTestLimited: boolean) {
  return isTestLimited
    ? { completenessStatus: 'INCOMPLETE_TEST_BOOK' as const, publishReady: false as const }
    : {};
}
