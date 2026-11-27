import { BookFinalizationPromptBuilder } from '../../../modules/book-project/book-finalization-prompt.builder';
import { BookPlanningPromptBuilder } from '../../../modules/book-project/book-planning-prompt.builder';
import type { BookPlanningContext } from '../../../modules/book-project/book-planning.types';
import { BookWritingPromptBuilder } from '../../../modules/book-project/book-writing-prompt.builder';
import { bookFinalizationConfig } from '../../../modules/book-project/config/book-finalization.config';
import { bookPlanningConfig } from '../../../modules/book-project/config/book-planning.config';
import { bookWritingConfig } from '../../../modules/book-project/config/book-writing.config';
import { GenerationRequestStage } from '../../../modules/book-project/entities/generation-request.entity';
import { PromptRegistryService } from './prompt-registry.service';

describe('Prompt registry generation compatibility', () => {
  const registry = new PromptRegistryService();

  it('preserves the canonical planning prompt contract', () => {
    const context = {
      bookType: 'nonfiction', bookTitle: 'APC', language: 'en', lengthProfile: { key: 'standard' },
      targetAudience: 'Authors', writingStyle: 'Professional', categoryBreadcrumb: [],
    } as unknown as BookPlanningContext;
    const setup = JSON.stringify({ title: 'APC', language: 'en', lengthProfile: { key: 'standard' }, targetAudience: 'Authors', writingStyle: 'Professional', additionalInstructions: null, categoryBreadcrumb: [] });
    const input = JSON.stringify({ inputReferenceIds: [] });
    const expectedPrefix = [
      'Return valid JSON only. Do not include markdown or commentary.',
      `Prompt template: book-planning.research.${bookPlanningConfig.promptVersion}.`,
      'Stage: RESEARCH.',
      'Book type profile: nonfiction.',
      `Book setup: ${setup}.`,
      `Previous inputs: ${input}.`,
    ].join('\n');
    expect(new BookPlanningPromptBuilder(registry).build(GenerationRequestStage.RESEARCH, context, { inputReferenceIds: [] }).startsWith(expectedPrefix)).toBe(true);
  });

  it('uses structured chapter writing while preserving the self-review contract', () => {
    const builder = new BookWritingPromptBuilder(registry);
    const prompt = builder.chapter({ chapterKey: 'chapter-1' });
    expect(prompt).toContain(`Prompt template: book-writing.chapter.${bookWritingConfig.promptVersion}.`);
    expect(prompt).toContain('"contentBlocks"');
    expect(prompt).toContain('Do not return markdown fences or a plain-markdown chapter.');
    expect(builder.review({ chapterKey: 'chapter-1' })).toContain(`Prompt template: book-writing.self-review.${bookWritingConfig.promptVersion}.`);
  });

  it('preserves finalization stage prompt contracts', () => {
    const builder = new BookFinalizationPromptBuilder(registry);
    const prompt = builder.build(GenerationRequestStage.CONSISTENCY_REVIEW, { manuscript: 'content' });
    expect(prompt).toContain(`Prompt template: book-finalization.consistency_review.${bookFinalizationConfig.promptVersion}.`);
    expect(prompt).toContain('Stage: CONSISTENCY_REVIEW.');
    expect(prompt).toContain('Input: {"manuscript":"content"}.');
  });
});
