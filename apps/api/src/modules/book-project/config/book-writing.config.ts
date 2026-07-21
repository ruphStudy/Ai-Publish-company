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
  chapterTimeoutMs: Math.max(
    numberConfig(process.env.BOOK_WRITING_STAGE_TIMEOUT_MS, 2100000),
    numberConfig(process.env.BOOK_WRITING_CHAPTER_TIMEOUT_MS, 2100000),
  ),
  orchestrationVersion: process.env.BOOK_WRITING_ORCHESTRATION_VERSION ?? 'book-writing-v1',
};
