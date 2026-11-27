export enum ContentBlockType {
  PARAGRAPH = 'paragraph', HEADING = 'heading', STORY = 'story', QUOTE = 'quote', KEY_TAKEAWAY = 'key_takeaway',
  TIP = 'tip', WARNING = 'warning', EXAMPLE = 'example', CASE_STUDY = 'case_study', CHECKLIST = 'checklist',
  ACTION_PLAN = 'action_plan', FRAMEWORK = 'framework', EXERCISE = 'exercise', REFLECTION = 'reflection', FAQ = 'faq',
  COMPARISON = 'comparison', TOOL_RECOMMENDATION = 'tool_recommendation', RESOURCE = 'resource',
  CROSS_REFERENCE = 'cross_reference', EXPERT_PROFILE = 'expert_profile', CHAPTER_SUMMARY = 'chapter_summary',
  VISUAL_PLACEHOLDER = 'visual_placeholder',
}

export type AudienceLevel = 'beginner' | 'intermediate' | 'advanced' | 'all';

export interface StructuredContentBlock {
  id: string;
  type: ContentBlockType;
  title?: string;
  content?: string;
  metadata: Record<string, unknown>;
  order: number;
  purpose: string;
  audienceLevel: AudienceLevel;
  visualIntent?: string;
  sourceReferences?: string[];
  qualityScore?: number;
  quoteText?: string;
  attribution?: string;
  items?: unknown[];
  questions?: unknown[];
  columns?: unknown[];
  rows?: unknown[];
  comparisonData?: Record<string, unknown>;
  steps?: unknown[];
  components?: unknown[];
  options?: unknown[];
  prompts?: unknown[];
  keyTakeaways?: unknown[];
  description?: string;
  summaryItems?: unknown[];
  instructions?: string;
  name?: string;
  reason?: string;
  url?: string;
  reference?: string;
  targetChapter?: string;
  profile?: string;
  bio?: string;
  expertise?: unknown[];
  context?: string;
  challenge?: string;
  problem?: string;
  solution?: string;
  outcome?: string;
  lessons?: unknown[];
  [key: string]: unknown;
}

export enum PublishingProfileKey {
  TECHNICAL = 'technical', BUSINESS = 'business', SELF_HELP = 'self_help', BIOGRAPHY = 'biography',
  HEALTH = 'health', FINANCE = 'finance', COOKBOOK = 'cookbook', EDUCATION = 'education',
  GENERAL_NONFICTION = 'general_nonfiction',
}

export interface PublishingProfile {
  key: PublishingProfileKey;
  preferredBlockTypes: ContentBlockType[];
  discouragedBlockTypes: ContentBlockType[];
  requiredChapterElements: ContentBlockType[];
  storytellingIntensity: number;
  visualDensity: number;
  learningRetentionIntensity: number;
  tone: string;
  paragraphDensityLimits: { maximumConsecutive: number; maximumRatio: number };
}

export interface ReaderExperiencePlan {
  openingHookType: ContentBlockType;
  orderedBlockSequence: ContentBlockType[];
  storyPlacements: number[];
  examples: Array<{ placement: number; purpose: string }>;
  visualIntents: Array<{ placement: number; intent: string }>;
  reflectionOrExercisePlacement: number | null;
  chapterEnding: ContentBlockType;
  retentionElements: ContentBlockType[];
  publishingProfile: PublishingProfileKey;
}

export interface StructuredChapterQualityScores {
  structure: number;
  engagement: number;
  readability: number;
  blockVariety: number;
  actionability: number;
  learningRetention: number;
  visualIntent: number;
  genreFit: number;
  total: number;
}

export interface StructuredChapterContent {
  chapterKey: string;
  chapterNumber: number;
  title: string;
  contentBlocks: StructuredContentBlock[];
  chapterSummary: string;
  transitionToNextChapter: string;
  estimatedWordCount: number;
  actualWordCount: number;
  qualityScores: StructuredChapterQualityScores;
  [key: string]: unknown;
}
