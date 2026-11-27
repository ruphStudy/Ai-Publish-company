import { ServiceUnavailableException } from '@nestjs/common';

export enum ChapterReviewDecision {
  ACCEPT = 'ACCEPT',
  REVISE = 'REVISE',
  REGENERATE = 'REGENERATE',
  FAIL = 'FAIL',
}

export interface NormalizedChapterReview {
  decision: ChapterReviewDecision;
  score: number | null;
  feedback: Record<string, unknown>;
}

const DECISIONS: Record<string, ChapterReviewDecision> = {
  ACCEPT: ChapterReviewDecision.ACCEPT,
  ACCEPTED: ChapterReviewDecision.ACCEPT,
  APPROVED: ChapterReviewDecision.ACCEPT,
  OK: ChapterReviewDecision.ACCEPT,
  PASS: ChapterReviewDecision.ACCEPT,
  PASSED: ChapterReviewDecision.ACCEPT,
  CORRECT: ChapterReviewDecision.REVISE,
  NEEDS_REVISION: ChapterReviewDecision.REVISE,
  REVISE: ChapterReviewDecision.REVISE,
  REGENERATE: ChapterReviewDecision.REGENERATE,
  REJECT: ChapterReviewDecision.REGENERATE,
  REWRITE: ChapterReviewDecision.REGENERATE,
  FAIL: ChapterReviewDecision.FAIL,
  FAILED: ChapterReviewDecision.FAIL,
};

export function normalizeChapterReview(value: Record<string, unknown>): NormalizedChapterReview {
  const rawDecision = value.decision ?? value.reviewDecision ?? value.status ?? value.result;
  let decision = typeof rawDecision === 'string' ? DECISIONS[rawDecision.trim().toUpperCase().replace(/[ -]+/g, '_')] : undefined;
  if (!decision && value.passed === true) decision = ChapterReviewDecision.ACCEPT;
  if (!decision && value.passed === false && value.recoverable === true) decision = ChapterReviewDecision.REGENERATE;
  if (!decision && value.passed === false && value.recoverable === false) decision = ChapterReviewDecision.FAIL;
  if (!decision) throw new ServiceUnavailableException('CHAPTER_REVIEW_MALFORMED_RESPONSE: missing or unknown review decision');

  const rawScore = value.score ?? value.overallScore ?? value.qualityScore;
  let score: number | null = null;
  if (rawScore !== undefined && rawScore !== null) {
    score = Number(rawScore);
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      throw new ServiceUnavailableException('CHAPTER_REVIEW_MALFORMED_RESPONSE: review score must be between 0 and 100');
    }
  }
  return { decision, score, feedback: value };
}
