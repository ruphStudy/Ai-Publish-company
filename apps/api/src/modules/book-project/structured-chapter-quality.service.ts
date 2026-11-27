import { Injectable } from '@nestjs/common';
import { PublishingProfile } from './structured-content.types';
import { ContentBlockType as B, StructuredChapterQualityScores, StructuredContentBlock } from './structured-content.types';

@Injectable()
export class StructuredChapterQualityService {
  score(blocks: StructuredContentBlock[], profile: PublishingProfile): StructuredChapterQualityScores {
    const types = blocks.map((block) => block.type);
    const unique = new Set(types);
    const words = blocks.reduce((sum, block) => sum + this.words(block), 0);
    const paragraphs = types.filter((type) => type === B.PARAGRAPH).length;
    const preferred = types.filter((type) => profile.preferredBlockTypes.includes(type)).length;
    const structure = this.bound(55 + (types[0] !== B.HEADING ? 15 : 0) + (types.at(-1) === B.CHAPTER_SUMMARY ? 30 : 0));
    const engagement = this.bound(45 + types.filter((type) => [B.STORY, B.QUOTE, B.EXAMPLE, B.CASE_STUDY, B.REFLECTION].includes(type)).length * 12);
    const readability = this.bound(words ? 90 - Math.max(0, words / blocks.length - 120) / 2 : 0);
    const blockVariety = this.bound(unique.size * 14);
    const actionability = this.bound(40 + types.filter((type) => [B.TIP, B.CHECKLIST, B.ACTION_PLAN, B.EXERCISE, B.TOOL_RECOMMENDATION].includes(type)).length * 15);
    const learningRetention = this.bound(35 + types.filter((type) => [B.KEY_TAKEAWAY, B.EXERCISE, B.REFLECTION, B.FAQ, B.CHAPTER_SUMMARY].includes(type)).length * 13);
    const visualIntent = this.bound(35 + blocks.filter((block) => block.visualIntent || block.type === B.VISUAL_PLACEHOLDER).length * 25);
    const genreFit = this.bound(blocks.length ? (preferred / blocks.length) * 100 - (paragraphs / blocks.length > profile.paragraphDensityLimits.maximumRatio ? 15 : 0) : 0);
    const dimensions = { structure, engagement, readability, blockVariety, actionability, learningRetention, visualIntent, genreFit };
    return { ...dimensions, total: Math.round(Object.values(dimensions).reduce((sum, score) => sum + score, 0) / 8) };
  }

  private bound(value: number) {
    return Math.round(Math.max(0, Math.min(100, value)));
  }

  private words(value: unknown): number {
    if (typeof value === 'string') return value.trim().split(/\s+/).filter(Boolean).length;
    if (Array.isArray(value)) return value.reduce((sum, item) => sum + this.words(item), 0);
    if (value && typeof value === 'object') return Object.entries(value as Record<string, unknown>).filter(([key]) => !['id', 'type', 'purpose', 'audienceLevel'].includes(key)).reduce((sum, [, item]) => sum + this.words(item), 0);
    return 0;
  }
}
