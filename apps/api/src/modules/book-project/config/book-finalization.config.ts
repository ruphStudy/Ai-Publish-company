import { GenerationRequestStage } from '../entities/generation-request.entity';

const numberConfig = (value: string | undefined, fallback: number) => {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const bookFinalizationConfig = {
  jobKey: 'book.finalization.review_ready',
  orchestrationVersion: process.env.BOOK_FINALIZATION_ORCHESTRATION_VERSION ?? 'book-finalization-v1',
  promptVersion: process.env.BOOK_FINALIZATION_PROMPT_VERSION ?? 'v1',
  minimumQualityScore: numberConfig(process.env.BOOK_FINALIZATION_MINIMUM_QUALITY_SCORE, 82),
  warningQualityScore: numberConfig(process.env.BOOK_FINALIZATION_WARNING_QUALITY_SCORE, 88),
  correctionCycleLimit: numberConfig(process.env.BOOK_FINALIZATION_CORRECTION_CYCLE_LIMIT, 2),
  stageTimeoutMs: numberConfig(process.env.BOOK_FINALIZATION_STAGE_TIMEOUT_MS, 2400000),
  progress: {
    [GenerationRequestStage.MANUSCRIPT_ASSEMBLY]: 87,
    [GenerationRequestStage.CONSISTENCY_REVIEW]: 89,
    [GenerationRequestStage.DUPLICATION_REVIEW]: 91,
    [GenerationRequestStage.FACTUAL_CONFIDENCE_REVIEW]: 93,
    [GenerationRequestStage.FRONT_MATTER_GENERATION]: 95,
    [GenerationRequestStage.BACK_MATTER_GENERATION]: 96,
    [GenerationRequestStage.LANGUAGE_AND_STYLE_PASS]: 98,
    [GenerationRequestStage.FINAL_QUALITY_EVALUATION]: 99,
    [GenerationRequestStage.REVIEW_READY]: 100,
  },
  qualityWeights: {
    completeness: 1.2,
    structure: 1,
    coherence: 1,
    readability: 1,
    toneConsistency: 0.8,
    audienceAlignment: 0.8,
    chapterObjectiveCoverage: 1,
    duplication: 1,
    factualConfidence: 1.2,
    terminologyConsistency: 0.8,
    transitionQuality: 0.8,
    frontMatterCompleteness: 0.6,
    backMatterCompleteness: 0.6,
    lengthCompliance: 0.8,
  },
};
