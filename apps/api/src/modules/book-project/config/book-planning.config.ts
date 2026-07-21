import { GenerationRequestStage } from '../entities/generation-request.entity';

const numberConfig = (value: string | undefined, fallback: number) => {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export interface BookLengthProfile {
  key: string;
  targetTotalWords: number;
  minimumTotalWords: number;
  maximumTotalWords: number;
  recommendedChapterRange: [number, number];
  minimumChapterWords: number;
  maximumChapterWords: number;
  frontMatterAllowance: number;
  backMatterAllowance: number;
}

export const bookPlanningConfig = {
  orchestrationVersion: process.env.BOOK_PLANNING_ORCHESTRATION_VERSION ?? 'book-planning-v1',
  promptVersion: process.env.BOOK_PLANNING_PROMPT_VERSION ?? 'v1',
  completionProgress: numberConfig(process.env.BOOK_PLANNING_COMPLETION_PROGRESS, 55),
  staleRunningTimeoutMs: numberConfig(process.env.BOOK_PLANNING_STALE_RUNNING_TIMEOUT_MS, 15 * 60 * 1000),
  stageTimeoutMs: numberConfig(process.env.BOOK_PLANNING_STAGE_TIMEOUT_MS, 900000),
  progress: {
    [GenerationRequestStage.RESEARCH]: numberConfig(process.env.BOOK_PLANNING_PROGRESS_RESEARCH, 10),
    [GenerationRequestStage.KNOWLEDGE_SYNTHESIS]: numberConfig(process.env.BOOK_PLANNING_PROGRESS_KNOWLEDGE_SYNTHESIS, 20),
    [GenerationRequestStage.BOOK_STRATEGY]: numberConfig(process.env.BOOK_PLANNING_PROGRESS_BOOK_STRATEGY, 30),
    [GenerationRequestStage.BOOK_BLUEPRINT]: numberConfig(process.env.BOOK_PLANNING_PROGRESS_BOOK_BLUEPRINT, 40),
    [GenerationRequestStage.OUTLINE]: numberConfig(process.env.BOOK_PLANNING_PROGRESS_OUTLINE, 48),
    [GenerationRequestStage.CHAPTER_PLANNING]: numberConfig(process.env.BOOK_PLANNING_PROGRESS_CHAPTER_PLANNING, 55),
  },
  lengthProfiles: {
    short: {
      key: 'short',
      targetTotalWords: 18000,
      minimumTotalWords: 12000,
      maximumTotalWords: 24000,
      recommendedChapterRange: [6, 9],
      minimumChapterWords: 1500,
      maximumChapterWords: 3500,
      frontMatterAllowance: 1200,
      backMatterAllowance: 1200,
    },
    standard: {
      key: 'standard',
      targetTotalWords: 35000,
      minimumTotalWords: 28000,
      maximumTotalWords: 45000,
      recommendedChapterRange: [8, 12],
      minimumChapterWords: 2500,
      maximumChapterWords: 5000,
      frontMatterAllowance: 1800,
      backMatterAllowance: 2200,
    },
    detailed: {
      key: 'detailed',
      targetTotalWords: 60000,
      minimumTotalWords: 45000,
      maximumTotalWords: 75000,
      recommendedChapterRange: [12, 18],
      minimumChapterWords: 3000,
      maximumChapterWords: 6500,
      frontMatterAllowance: 2500,
      backMatterAllowance: 3500,
    },
  } satisfies Record<string, BookLengthProfile>,
};
