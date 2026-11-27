import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PublishingProfileRegistry } from './publishing-profile.registry';
import { StructuredChapterQualityService } from './structured-chapter-quality.service';
import { AudienceLevel, ContentBlockType, ReaderExperiencePlan, StructuredChapterContent, StructuredContentBlock } from './structured-content.types';

export interface StructuredValidationIssue {
  blockId: string | null;
  blockType: string | null;
  fieldPath: string;
  reason: string;
  repairable: boolean;
}

export class StructuredChapterValidationError extends ServiceUnavailableException {
  readonly code = 'STRUCTURED_CHAPTER_VALIDATION_FAILED';
  constructor(readonly issues: StructuredValidationIssue[], readonly chapterKey?: string) {
    const issue = issues[0] ?? { blockId: null, blockType: null, fieldPath: 'chapter', reason: 'Unknown structured validation failure' };
    const index = issue.fieldPath.match(/^contentBlocks\[(\d+)\]/)?.[1] ?? 'none';
    super(`STRUCTURED_CHAPTER_VALIDATION_FAILED: chapterKey=${chapterKey ?? 'unknown'} blockIndex=${index} blockId=${issue.blockId ?? 'none'} blockType=${issue.blockType ?? 'none'} fieldPath=${issue.fieldPath} reason=${issue.reason}`);
  }
}

const BLOCK_TYPES = new Set(Object.values(ContentBlockType));
const AUDIENCE_LEVELS = new Set<AudienceLevel>(['beginner', 'intermediate', 'advanced', 'all']);
const ENDINGS = new Set([ContentBlockType.CHAPTER_SUMMARY, ContentBlockType.ACTION_PLAN, ContentBlockType.REFLECTION, ContentBlockType.EXERCISE, ContentBlockType.KEY_TAKEAWAY]);
const REQUIRED_CONTENT_BLOCKS = new Set([
  ContentBlockType.PARAGRAPH, ContentBlockType.STORY, ContentBlockType.KEY_TAKEAWAY,
  ContentBlockType.TIP, ContentBlockType.WARNING, ContentBlockType.EXAMPLE,
]);

@Injectable()
export class StructuredChapterValidator {
  constructor(private readonly profiles: PublishingProfileRegistry, private readonly quality: StructuredChapterQualityService) {}

  normalize(value: Record<string, unknown>, expected: { chapterKey: string; chapterNumber: number; readerExperiencePlan: ReaderExperiencePlan }): StructuredChapterContent {
    const rawBlocks = Array.isArray(value.contentBlocks) ? value.contentBlocks : [];
    if (!rawBlocks.length) throw new StructuredChapterValidationError([{ blockId: null, blockType: null, fieldPath: 'contentBlocks', reason: 'At least one content block is required', repairable: true }]);
    const seen = new Set<string>();
    const issues: StructuredValidationIssue[] = [];
    const blocks = rawBlocks.map((raw, index) => this.block(raw, index, seen, issues)).filter((block): block is StructuredContentBlock => Boolean(block));
    if (issues.length) throw new StructuredChapterValidationError(issues);
    blocks.sort((a, b) => a.order - b.order).forEach((block, index) => { block.order = index + 1; });
    const profile = this.profiles.get(expected.readerExperiencePlan.publishingProfile);
    this.editorial(blocks, profile, value);
    const actualWordCount = blocks.reduce((sum, block) => sum + this.words(block), 0);
    const qualityScores = this.quality.score(blocks, profile);
    return {
      ...this.cleanObject(value), chapterKey: expected.chapterKey, chapterNumber: expected.chapterNumber,
      title: this.requiredChapterString(value.title, 'title'), contentBlocks: blocks,
      chapterSummary: this.summary(value, blocks), transitionToNextChapter: this.string(value.transitionToNextChapter) ?? '',
      estimatedWordCount: this.positive(value.estimatedWordCount, actualWordCount), actualWordCount,
      publishingProfile: profile.key, readerExperiencePlan: expected.readerExperiencePlan, qualityScores,
    };
  }

  private block(value: unknown, index: number, seen: Set<string>, issues: StructuredValidationIssue[]): StructuredContentBlock | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      issues.push({ blockId: null, blockType: null, fieldPath: `contentBlocks[${index}]`, reason: 'Block must be an object', repairable: true });
      return null;
    }
    const raw = this.cleanObject(value as Record<string, unknown>);
    const normalizedType = this.normalizeType(raw.type ?? raw.blockType ?? raw.block_type ?? raw.kind);
    const sourceId = this.string(raw.id ?? raw.blockId);
    const issueBase = { blockId: sourceId, blockType: normalizedType };
    if (!normalizedType || !BLOCK_TYPES.has(normalizedType as ContentBlockType)) {
      issues.push({ ...issueBase, fieldPath: `contentBlocks[${index}].type`, reason: `Unknown content block type ${String(raw.type ?? raw.blockType ?? raw.kind ?? '')}`, repairable: true });
      return null;
    }
    const type = normalizedType as ContentBlockType;
    let id = sourceId ?? `block-${index + 1}-${randomUUID().slice(0, 8)}`;
    if (seen.has(id)) id = `${id}-${index + 1}`;
    seen.add(id);
    const title = this.string(raw.title ?? raw.heading);
    const content = this.contentAlias(type, raw);
    const purpose = this.string(raw.purpose);
    const visualIntent = this.string(raw.visualIntent ?? raw.visual_intent);
    if (!purpose) issues.push({ blockId: id, blockType: type, fieldPath: `contentBlocks[${index}].purpose`, reason: 'Purpose is required', repairable: true });
    const block: StructuredContentBlock = {
      id, type, ...(title ? { title } : {}), ...(content ? { content } : {}),
      metadata: this.object(raw.metadata), order: this.positive(raw.order, index + 1), purpose: purpose ?? '',
      audienceLevel: AUDIENCE_LEVELS.has(String(raw.audienceLevel ?? raw.audience_level).toLowerCase() as AudienceLevel) ? String(raw.audienceLevel ?? raw.audience_level).toLowerCase() as AudienceLevel : 'all',
      sourceReferences: this.stringArray(raw.sourceReferences ?? raw.source_references),
      ...(visualIntent ? { visualIntent } : {}),
      ...(Number.isFinite(Number(raw.qualityScore)) ? { qualityScore: Math.max(0, Math.min(100, Number(raw.qualityScore))) } : {}),
    };
    this.copyStructuredFields(block, raw);
    this.validateBlock(block, index, issues);
    return block;
  }

  private validateBlock(block: StructuredContentBlock, index: number, issues: StructuredValidationIssue[]) {
    const missing = (fieldPath: string, reason: string) => issues.push({ blockId: block.id, blockType: block.type, fieldPath: `contentBlocks[${index}].${fieldPath}`, reason, repairable: true });
    if (REQUIRED_CONTENT_BLOCKS.has(block.type) && !this.hasText(block.content)) missing('content', 'Non-empty content is required for this block type');
    if (block.type === ContentBlockType.QUOTE && !this.hasText(block.quoteText) && !this.hasText(block.content)) missing('quoteText', 'Quote text is required');
    if (block.type === ContentBlockType.HEADING && !this.hasText(block.title) && !this.hasText(block.content)) missing('title', 'Title or content is required');
    if (block.type === ContentBlockType.CHECKLIST && !this.hasItems(block.items)) missing('items', 'Checklist items are required');
    if (block.type === ContentBlockType.ACTION_PLAN && !this.hasItems(block.steps) && !this.hasItems(block.items)) missing('steps', 'Action-plan steps or items are required');
    if (block.type === ContentBlockType.CASE_STUDY && !this.hasText(block.content) && !this.hasCaseStudy(block)) missing('content', 'Content or structured case-study fields are required');
    if (block.type === ContentBlockType.EXERCISE && !this.hasText(block.instructions) && !this.hasText(block.content)) missing('instructions', 'Exercise instructions or content are required');
    if (block.type === ContentBlockType.REFLECTION && !this.hasItems(block.prompts) && !this.hasItems(block.questions)) missing('prompts', 'Reflection prompts or questions are required');
    if (block.type === ContentBlockType.FAQ && !this.hasItems(block.items) && !this.hasItems(block.questions)) missing('items', 'FAQ items or questions are required');
    if (block.type === ContentBlockType.COMPARISON && !this.hasItems(block.rows) && !this.hasItems(block.options) && !this.hasObject(block.comparisonData)) missing('rows', 'Comparison rows, options, or structured comparison data are required');
    if (block.type === ContentBlockType.FRAMEWORK && !this.hasItems(block.steps) && !this.hasItems(block.components)) missing('steps', 'Framework steps or components are required');
    if (block.type === ContentBlockType.TOOL_RECOMMENDATION && !this.hasText(block.name) && !this.hasText(block.title)) missing('name', 'Tool name or title is required');
    if (block.type === ContentBlockType.TOOL_RECOMMENDATION && !this.hasText(block.reason) && !this.hasText(block.content)) missing('reason', 'Tool reason or content is required');
    if (block.type === ContentBlockType.RESOURCE && !this.hasText(block.title) && !this.hasText(block.name)) missing('title', 'Resource title or name is required');
    if (block.type === ContentBlockType.RESOURCE && ![block.url, block.reference, block.description, block.content].some((value) => this.hasText(value))) missing('reference', 'Resource URL, reference, description, or content is required');
    if (block.type === ContentBlockType.CROSS_REFERENCE && !this.hasText(block.targetChapter) && !this.hasText(block.reference)) missing('targetChapter', 'Target chapter or reference is required');
    if (block.type === ContentBlockType.EXPERT_PROFILE && !this.hasText(block.name) && !this.hasText(block.title)) missing('name', 'Expert name is required');
    if (block.type === ContentBlockType.EXPERT_PROFILE && ![block.profile, block.bio, block.content].some((value) => this.hasText(value)) && !this.hasItems(block.expertise)) missing('profile', 'Expert profile content or fields are required');
    if (block.type === ContentBlockType.VISUAL_PLACEHOLDER && !this.hasText(block.visualIntent) && !this.hasText(block.description)) missing('visualIntent', 'Visual intent or description is required');
    if (block.type === ContentBlockType.CHAPTER_SUMMARY && !this.hasText(block.content) && !this.hasItems(block.summaryItems) && !this.hasItems(block.keyTakeaways)) missing('content', 'Content, summary items, or key takeaways are required');
  }

  private copyStructuredFields(block: StructuredContentBlock, raw: Record<string, unknown>) {
    const quoteText = this.string(raw.quoteText ?? raw.quote ?? raw.quote_text);
    const attribution = this.string(raw.attribution ?? raw.author ?? raw.source);
    const description = this.string(raw.description);
    if (quoteText) block.quoteText = quoteText;
    if (attribution) block.attribution = attribution;
    if (description) block.description = description;
    for (const [target, aliases] of Object.entries({ items: ['items', 'checklistItems', 'checklist_items'], questions: ['questions', 'faqs'], prompts: ['prompts', 'reflectionPrompts', 'reflection_prompts'], columns: ['columns'], rows: ['rows'], options: ['options'], steps: ['steps', 'actionSteps', 'action_steps'], components: ['components'], summaryItems: ['summaryItems', 'summary_items'], keyTakeaways: ['keyTakeaways', 'key_takeaways'], expertise: ['expertise'], lessons: ['lessons', 'keyLessons', 'key_lessons'] })) {
      const value = aliases.map((alias) => raw[alias]).find(Array.isArray);
      block[target] = Array.isArray(value) ? this.cleanArray(value) : [];
    }
    const comparison = raw.comparisonData ?? raw.comparison_data;
    if (comparison && typeof comparison === 'object' && !Array.isArray(comparison)) block.comparisonData = this.cleanObject(comparison as Record<string, unknown>);
    for (const [target, aliases] of Object.entries({
      instructions: ['instructions', 'instruction'], name: ['name', 'toolName', 'expertName'], reason: ['reason', 'recommendationReason'],
      url: ['url', 'link'], reference: ['reference', 'referenceId', 'targetReference'], targetChapter: ['targetChapter', 'targetChapterKey', 'target_chapter'],
      profile: ['profile', 'profileContent'], bio: ['bio', 'biography'], context: ['context'], challenge: ['challenge'], problem: ['problem'],
      solution: ['solution'], outcome: ['outcome', 'result'],
    })) {
      const value = aliases.map((alias) => this.string(raw[alias])).find(Boolean);
      if (value) block[target] = value;
    }
  }

  private editorial(blocks: StructuredContentBlock[], profile: ReturnType<PublishingProfileRegistry['get']>, chapter: Record<string, unknown>) {
    const firstText = this.string(blocks[0].content) ?? this.string(blocks[0].title) ?? '';
    if (blocks[0].type === ContentBlockType.HEADING || (chapter.definitionOpeningRequired !== true && /^definition\b/i.test(firstText))) this.editorialError(blocks[0], 'contentBlocks[0]', 'Chapter must begin with an opening hook, not a definition or heading');
    if (!ENDINGS.has(blocks.at(-1)?.type as ContentBlockType)) this.editorialError(blocks.at(-1), `contentBlocks[${blocks.length - 1}]`, 'Chapter output requires an ending block');
    let consecutive = 0;
    for (const block of blocks) { consecutive = block.type === ContentBlockType.PARAGRAPH ? consecutive + 1 : 0; if (consecutive > profile.paragraphDensityLimits.maximumConsecutive) this.editorialError(block, 'contentBlocks', 'Chapter exceeds consecutive paragraph density limit'); }
    if (blocks.filter((block) => block.type === ContentBlockType.PARAGRAPH).length / blocks.length > profile.paragraphDensityLimits.maximumRatio) this.editorialError(null, 'contentBlocks', 'Chapter exceeds paragraph density ratio');
    const sequence = blocks.map((block) => block.type); const midpoint = Math.floor(blocks.length / 2);
    if (midpoint >= 3 && sequence.slice(0, midpoint).every((type, index) => type === sequence[midpoint + index])) this.editorialError(null, 'contentBlocks', 'Chapter contains a repetitive block sequence');
    const complex = /complex|advanced|technical|framework|system/i.test(JSON.stringify(chapter));
    if (complex && !blocks.some((block) => [ContentBlockType.EXAMPLE, ContentBlockType.CASE_STUDY].includes(block.type))) this.editorialError(null, 'contentBlocks', 'Complex chapter requires an example');
    const instructional = /instruction|learn|apply|practice|guide|how to/i.test(JSON.stringify(chapter));
    if (instructional && !blocks.some((block) => [ContentBlockType.KEY_TAKEAWAY, ContentBlockType.ACTION_PLAN, ContentBlockType.CHECKLIST, ContentBlockType.EXERCISE].includes(block.type))) this.editorialError(null, 'contentBlocks', 'Instructional chapter requires a practical takeaway');
  }

  private editorialError(block: StructuredContentBlock | null | undefined, fieldPath: string, reason: string): never { throw new StructuredChapterValidationError([{ blockId: block?.id ?? null, blockType: block?.type ?? null, fieldPath, reason, repairable: true }]); }
  private summary(value: Record<string, unknown>, blocks: StructuredContentBlock[]) {
    const summary = blocks.find((block) => block.type === ContentBlockType.CHAPTER_SUMMARY);
    return [this.string(value.chapterSummary), this.string(value.summary), this.string(summary?.content), this.stringArray(summary?.summaryItems).join(' '), this.stringArray(summary?.keyTakeaways).join(' ')]
      .find((item) => Boolean(item)) ?? '';
  }
  private contentAlias(type: ContentBlockType, raw: Record<string, unknown>) {
    const aliases: unknown[] = [raw.content, raw.text, raw.body];
    if (type === ContentBlockType.QUOTE) aliases.push(raw.quoteText, raw.quote_text, raw.quote);
    if (type === ContentBlockType.CHAPTER_SUMMARY) aliases.push(raw.summary);
    if ([ContentBlockType.VISUAL_PLACEHOLDER, ContentBlockType.RESOURCE].includes(type)) aliases.push(raw.description);
    return aliases.map((value) => this.string(value)).find(Boolean) ?? null;
  }
  private requiredChapterString(value: unknown, field: string) { const result = this.string(value); if (!result) throw new StructuredChapterValidationError([{ blockId: null, blockType: null, fieldPath: field, reason: `${field} is required`, repairable: true }]); return result; }
  private normalizeType(value: unknown) { const result = this.string(value); return result?.toLowerCase().replace(/[\s-]+/g, '_') ?? null; }
  private string(value: unknown) { return typeof value === 'string' && value.trim() ? value.trim() : null; }
  private stringArray(value: unknown): string[] { return Array.isArray(value) ? value.map((item) => this.string(item)).filter((item): item is string => Boolean(item)) : []; }
  private object(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? this.cleanObject(value as Record<string, unknown>) : {}; }
  private cleanObject(value: Record<string, unknown>): Record<string, unknown> { return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null && item !== undefined).map(([key, item]) => [key, Array.isArray(item) ? this.cleanArray(item) : item && typeof item === 'object' ? this.cleanObject(item as Record<string, unknown>) : typeof item === 'string' ? item.trim() : item])); }
  private cleanArray(value: unknown[]): unknown[] { return value.filter((item) => item !== null && item !== undefined).map((item) => item && typeof item === 'object' && !Array.isArray(item) ? this.cleanObject(item as Record<string, unknown>) : typeof item === 'string' ? item.trim() : item); }
  private positive(value: unknown, fallback: number) { const number = Number(value); return Number.isFinite(number) && number > 0 ? number : fallback; }
  private hasText(value: unknown) { return Boolean(this.string(value)); }
  private hasItems(value: unknown) { return Array.isArray(value) && value.length > 0; }
  private hasObject(value: unknown) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).length > 0; }
  private hasCaseStudy(block: StructuredContentBlock) { return [block.context, block.challenge, block.problem, block.solution, block.outcome].filter((value) => this.hasText(value)).length >= 2 || this.hasItems(block.lessons); }
  private words(value: unknown): number { if (typeof value === 'string') return value.trim().split(/\s+/).filter(Boolean).length; if (Array.isArray(value)) return value.reduce((sum, item) => sum + this.words(item), 0); if (value && typeof value === 'object') return Object.entries(value as Record<string, unknown>).filter(([key]) => !['id', 'type', 'purpose', 'audienceLevel', 'sourceReferences'].includes(key)).reduce((sum, [, item]) => sum + this.words(item), 0); return 0; }
}
