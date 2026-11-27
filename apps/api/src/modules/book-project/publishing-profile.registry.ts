import { Injectable } from '@nestjs/common';
import { ContentBlockType as B, PublishingProfile, PublishingProfileKey } from './structured-content.types';

const common = [B.HEADING, B.PARAGRAPH, B.EXAMPLE, B.KEY_TAKEAWAY, B.CHAPTER_SUMMARY];
const profile = (key: PublishingProfileKey, preferred: B[], required: B[], tone: string, maximumConsecutive: number, maximumRatio: number, storytellingIntensity = 2, visualDensity = 2, learningRetentionIntensity = 3): PublishingProfile => ({
  key, preferredBlockTypes: preferred, discouragedBlockTypes: [], requiredChapterElements: required,
  storytellingIntensity, visualDensity, learningRetentionIntensity, tone,
  paragraphDensityLimits: { maximumConsecutive, maximumRatio },
});

const PROFILES: Record<PublishingProfileKey, PublishingProfile> = {
  [PublishingProfileKey.TECHNICAL]: profile(PublishingProfileKey.TECHNICAL, [...common, B.FRAMEWORK, B.CHECKLIST, B.TOOL_RECOMMENDATION, B.VISUAL_PLACEHOLDER], [B.EXAMPLE, B.KEY_TAKEAWAY, B.CHAPTER_SUMMARY], 'precise, practical, and technically rigorous', 2, .45, 1, 4, 4),
  [PublishingProfileKey.BUSINESS]: profile(PublishingProfileKey.BUSINESS, [...common, B.CASE_STUDY, B.FRAMEWORK, B.ACTION_PLAN], [B.CASE_STUDY, B.KEY_TAKEAWAY, B.CHAPTER_SUMMARY], 'authoritative, concise, and outcome-oriented', 3, .55, 3, 2, 3),
  [PublishingProfileKey.SELF_HELP]: profile(PublishingProfileKey.SELF_HELP, [...common, B.STORY, B.REFLECTION, B.EXERCISE, B.ACTION_PLAN], [B.REFLECTION, B.ACTION_PLAN, B.CHAPTER_SUMMARY], 'empathetic, motivating, and practical', 3, .5, 4, 2, 5),
  [PublishingProfileKey.BIOGRAPHY]: profile(PublishingProfileKey.BIOGRAPHY, [...common, B.STORY, B.QUOTE, B.EXPERT_PROFILE], [B.STORY, B.CHAPTER_SUMMARY], 'narrative, vivid, and evidence-aware', 4, .6, 5, 2, 2),
  [PublishingProfileKey.HEALTH]: profile(PublishingProfileKey.HEALTH, [...common, B.WARNING, B.CHECKLIST, B.ACTION_PLAN, B.RESOURCE], [B.WARNING, B.KEY_TAKEAWAY, B.CHAPTER_SUMMARY], 'clear, cautious, supportive, and evidence-aware', 2, .45, 2, 3, 4),
  [PublishingProfileKey.FINANCE]: profile(PublishingProfileKey.FINANCE, [...common, B.WARNING, B.EXAMPLE, B.COMPARISON, B.CHECKLIST], [B.EXAMPLE, B.WARNING, B.CHAPTER_SUMMARY], 'precise, balanced, and risk-aware', 2, .45, 2, 3, 4),
  [PublishingProfileKey.COOKBOOK]: profile(PublishingProfileKey.COOKBOOK, [...common, B.CHECKLIST, B.TIP, B.WARNING, B.VISUAL_PLACEHOLDER], [B.CHECKLIST, B.TIP, B.CHAPTER_SUMMARY], 'clear, encouraging, and sensory', 2, .4, 2, 5, 4),
  [PublishingProfileKey.EDUCATION]: profile(PublishingProfileKey.EDUCATION, [...common, B.EXERCISE, B.REFLECTION, B.FAQ, B.VISUAL_PLACEHOLDER], [B.EXAMPLE, B.EXERCISE, B.CHAPTER_SUMMARY], 'clear, progressive, and learner-centered', 2, .45, 2, 4, 5),
  [PublishingProfileKey.GENERAL_NONFICTION]: profile(PublishingProfileKey.GENERAL_NONFICTION, [...common, B.STORY, B.CASE_STUDY, B.REFLECTION], [B.KEY_TAKEAWAY, B.CHAPTER_SUMMARY], 'engaging, credible, and accessible', 3, .55),
};

@Injectable()
export class PublishingProfileRegistry {
  get(value: unknown): PublishingProfile {
    const normalized = String(value ?? '').trim().toLowerCase().replace(/[ -]+/g, '_') as PublishingProfileKey;
    if (PROFILES[normalized]) return PROFILES[normalized];
    const source = String(value ?? '').toLowerCase();
    if (/technology|software|programming|developer|engineering|computer|artificial intelligence/.test(source)) return PROFILES[PublishingProfileKey.TECHNICAL];
    if (/finance|money|invest|accounting|wealth|econom/.test(source)) return PROFILES[PublishingProfileKey.FINANCE];
    if (/health|medical|wellness|fitness|nutrition/.test(source)) return PROFILES[PublishingProfileKey.HEALTH];
    if (/cook|recipe|food|culinary/.test(source)) return PROFILES[PublishingProfileKey.COOKBOOK];
    if (/education|teaching|student|learning|academic/.test(source)) return PROFILES[PublishingProfileKey.EDUCATION];
    if (/business|management|leadership|entrepreneur|marketing|sales/.test(source)) return PROFILES[PublishingProfileKey.BUSINESS];
    if (/biograph|memoir|life story/.test(source)) return PROFILES[PublishingProfileKey.BIOGRAPHY];
    if (/self.?help|personal development|motivation|habit/.test(source)) return PROFILES[PublishingProfileKey.SELF_HELP];
    return PROFILES[PublishingProfileKey.GENERAL_NONFICTION];
  }

  list(): PublishingProfile[] {
    return Object.values(PROFILES).map((item) => ({ ...item, preferredBlockTypes: [...item.preferredBlockTypes], discouragedBlockTypes: [...item.discouragedBlockTypes], requiredChapterElements: [...item.requiredChapterElements], paragraphDensityLimits: { ...item.paragraphDensityLimits } }));
  }
}
