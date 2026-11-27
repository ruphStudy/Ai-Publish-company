const numberConfig = (value: string | undefined, fallback: number) => {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const bookWritingConfig = {
  jobKey: 'book.chapter_generation.write',
  promptVersion: process.env.BOOK_WRITING_PROMPT_VERSION ?? 'v1',
  strategy: process.env.BOOK_WRITING_STRATEGY ?? 'sequential',
  progressStart: numberConfig(process.env.BOOK_WRITING_PROGRESS_START, 55),
  progressComplete: numberConfig(process.env.BOOK_WRITING_PROGRESS_COMPLETE, 85),
  chapterMaxRetries: numberConfig(process.env.BOOK_WRITING_CHAPTER_MAX_RETRIES, 2),
  maxSelfReviewAttempts: numberConfig(process.env.BOOK_WRITING_MAX_SELF_REVIEW_ATTEMPTS, 4),
  maxRevisionAttempts: numberConfig(process.env.BOOK_WRITING_MAX_REVISION_ATTEMPTS, 2),
  maxRegenerationAttempts: numberConfig(process.env.BOOK_WRITING_MAX_REGENERATION_ATTEMPTS, 2),
  maxStructuredRepairAttempts: numberConfig(process.env.BOOK_WRITING_MAX_STRUCTURED_REPAIR_ATTEMPTS, 1),
  chapterTimeoutMs: Math.max(
    numberConfig(process.env.BOOK_WRITING_STAGE_TIMEOUT_MS, 2100000),
    numberConfig(process.env.BOOK_WRITING_CHAPTER_TIMEOUT_MS, 2100000),
  ),
  orchestrationVersion: process.env.BOOK_WRITING_ORCHESTRATION_VERSION ?? 'book-writing-v1',
};

export type WritingSubstage = 'GENERATE' | 'SELF_REVIEW' | 'REVISION' | 'REPAIR' | 'PERSIST';

export function calculateWritingSubstageProgress(stage: WritingSubstage, chapterIndex: number, totalChapters: number, currentProgress: number) {
  const fractions: Record<WritingSubstage, number> = { GENERATE: 0.1, PERSIST: 0.3, SELF_REVIEW: 0.5, REVISION: 0.65, REPAIR: 0.75 };
  const span = bookWritingConfig.progressComplete - bookWritingConfig.progressStart;
  const candidate = Math.min(bookWritingConfig.progressComplete - 1, Math.round(bookWritingConfig.progressStart + ((chapterIndex + fractions[stage]) / Math.max(totalChapters, 1)) * span));
  return Math.max(currentProgress, candidate);
}
