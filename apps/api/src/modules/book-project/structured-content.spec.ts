import { PublishingProfileRegistry } from './publishing-profile.registry';
import { ReaderExperiencePlannerService } from './reader-experience-planner.service';
import { StructuredChapterQualityService } from './structured-chapter-quality.service';
import { StructuredChapterValidator } from './structured-chapter.validator';
import { ContentBlockType, PublishingProfileKey } from './structured-content.types';
import { GeneratedChapterSchema } from './entities/book-generation-artifacts.entity';
import { calculateWritingSubstageProgress } from './config/book-writing.config';

describe('Gold book structured content foundation', () => {
  const profiles = new PublishingProfileRegistry();
  const quality = new StructuredChapterQualityService();
  const validator = new StructuredChapterValidator(profiles, quality);
  const planner = new ReaderExperiencePlannerService(profiles);
  const experience = planner.plan({ purpose: 'Teach readers to apply a framework' }, { bookSetup: { bookType: 'technical' } });

  const chapter = () => ({
    chapterKey: 'chapter-1', chapterNumber: 1, title: 'A useful chapter', estimatedWordCount: 500,
    transitionToNextChapter: 'Next, apply the model.',
    contentBlocks: [
      { id: 'opening', type: 'example', content: 'A concrete opening scenario.', metadata: {}, order: 3, purpose: 'Hook the reader', audienceLevel: 'beginner' },
      { id: 'concept', type: 'paragraph', content: 'The model connects evidence to action.', metadata: {}, order: 1, purpose: 'Explain the concept', audienceLevel: 'beginner' },
      { id: 'takeaway', type: 'key_takeaway', content: 'Connect evidence to one next action.', metadata: {}, order: 4, purpose: 'Retain the lesson', audienceLevel: 'all' },
      { id: 'takeaway', type: 'chapter_summary', content: 'Evidence becomes useful through action.', metadata: {}, order: 5, purpose: 'Close the chapter', audienceLevel: 'all' },
    ],
  });

  it('creates a genre-aware reader-experience plan without chapter prose', () => {
    expect(experience.publishingProfile).toBe(PublishingProfileKey.TECHNICAL);
    expect(experience.orderedBlockSequence).toContain(ContentBlockType.EXAMPLE);
    expect(experience.chapterEnding).toBe(ContentBlockType.CHAPTER_SUMMARY);
    expect(experience).not.toHaveProperty('content');
  });

  it('normalizes block order, repairs duplicate IDs, and scores quality', () => {
    const result = validator.normalize(chapter(), { chapterKey: 'chapter-1', chapterNumber: 1, readerExperiencePlan: experience });
    expect(result.contentBlocks.map((block) => block.order)).toEqual([1, 2, 3, 4]);
    expect(new Set(result.contentBlocks.map((block) => block.id)).size).toBe(4);
    expect(result.qualityScores.total).toBeGreaterThan(0);
    expect(result.actualWordCount).toBeGreaterThan(0);
  });

  it.each([
    ['checklist', { items: ['Verify the input', 'Run the check'] }],
    ['quote', { quoteText: 'Clarity follows structure.' }],
    ['faq', { questions: [{ question: 'Why?', answer: 'To learn.' }] }],
    ['framework', { steps: ['Observe', 'Decide', 'Act'] }],
    ['visual_placeholder', { visualIntent: 'A three-step process diagram' }],
  ])('accepts %s without plain content when its type-specific fields are valid', (type, fields) => {
    const value = chapter();
    value.contentBlocks = [
      value.contentBlocks[0],
      { id: `valid-${type}`, type, metadata: {}, order: 4, purpose: 'Support the reader', audienceLevel: 'all', ...fields } as never,
      value.contentBlocks[2],
      value.contentBlocks[3],
    ];
    expect(() => validator.normalize(value, { chapterKey: 'chapter-1', chapterNumber: 1, readerExperiencePlan: experience })).not.toThrow();
  });

  it.each([
    ['action_plan', { steps: ['Choose a target', 'Measure the result'] }],
    ['case_study', { context: 'A small team had a bottleneck.', outcome: 'Cycle time improved.' }],
    ['exercise', { instructions: 'Apply the framework to one current problem.' }],
    ['reflection', { prompts: ['What changed in your understanding?'] }],
    ['comparison', { options: [{ name: 'Option A' }, { name: 'Option B' }] }],
    ['tool_recommendation', { name: 'Planning Board', reason: 'Makes dependencies visible.' }],
    ['resource', { title: 'Reference Guide', url: 'https://example.test/guide' }],
    ['cross_reference', { targetChapter: 'chapter-2' }],
    ['expert_profile', { name: 'Alex Expert', bio: 'An experienced practitioner.' }],
    ['chapter_summary', { keyTakeaways: ['Apply one change at a time.'] }],
  ])('accepts type-specific %s fields without generic content', (type, fields) => {
    const value = chapter();
    value.contentBlocks = [value.contentBlocks[0], { id: `valid-${type}`, type, metadata: {}, order: 2, purpose: 'Support the reader', audienceLevel: 'all', ...fields } as never, value.contentBlocks[2], value.contentBlocks[3]];
    expect(() => validator.normalize(value, { chapterKey: 'chapter-1', chapterNumber: 1, readerExperiencePlan: experience })).not.toThrow();
  });

  it('rejects a paragraph without content with block-specific details', () => {
    const value = chapter();
    value.contentBlocks[1] = { ...value.contentBlocks[1], content: '' };
    expect(() => validator.normalize(value, { chapterKey: 'chapter-1', chapterNumber: 1, readerExperiencePlan: experience })).toThrow(/blockType=paragraph.*fieldPath=contentBlocks\[1\]\.content/);
  });

  it('accepts valid blocks in a different order and repairs missing order values', () => {
    const value = chapter();
    value.contentBlocks = [value.contentBlocks[0], { ...value.contentBlocks[1], order: undefined as never }, value.contentBlocks[2], value.contentBlocks[3]];
    const result = validator.normalize(value, { chapterKey: 'chapter-1', chapterNumber: 1, readerExperiencePlan: experience });
    expect(result.contentBlocks.map((block) => block.order)).toEqual([1, 2, 3, 4]);
  });

  it('rejects unknown blocks and invalid editorial structure', () => {
    expect(() => validator.normalize({ ...chapter(), contentBlocks: [{ ...chapter().contentBlocks[0], type: 'unknown' }] }, { chapterKey: 'chapter-1', chapterNumber: 1, readerExperiencePlan: experience })).toThrow('Unknown content block type');
    expect(() => validator.normalize({ ...chapter(), contentBlocks: [{ ...chapter().contentBlocks[0], type: 'heading', order: 1 }, ...chapter().contentBlocks.slice(1).map((block, index) => ({ ...block, order: index + 2 }))] }, { chapterKey: 'chapter-1', chapterNumber: 1, readerExperiencePlan: experience })).toThrow('opening hook');
  });

  it('keeps all publishing profiles available from one registry', () => {
    expect(profiles.list()).toHaveLength(9);
    expect(profiles.get('finance').requiredChapterElements).toContain(ContentBlockType.WARNING);
  });

  it('keeps legacy chapter documents valid when structured blocks are absent', () => {
    const contentPath = GeneratedChapterSchema.path('contentBlocks') as unknown as { options: { default: unknown } };
    expect(contentPath.options.default).toEqual([]);
    expect(GeneratedChapterSchema.path('content')).toBeDefined();
  });

  it('advances one-chapter writing progress beyond 55 without moving backwards', () => {
    const generated = calculateWritingSubstageProgress('GENERATE', 0, 1, 55);
    const reviewed = calculateWritingSubstageProgress('SELF_REVIEW', 0, 1, generated);
    const afterRevision = calculateWritingSubstageProgress('SELF_REVIEW', 0, 1, calculateWritingSubstageProgress('REVISION', 0, 1, reviewed));
    expect(generated).toBeGreaterThan(55);
    expect(reviewed).toBeGreaterThan(generated);
    expect(afterRevision).toBeGreaterThanOrEqual(reviewed);
  });
});
