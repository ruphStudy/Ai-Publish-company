export enum PromptCategory {
  RESEARCH = 'RESEARCH',
  BOOK_PLANNING = 'BOOK_PLANNING',
  OUTLINE = 'OUTLINE',
  CHAPTER_PLANNING = 'CHAPTER_PLANNING',
  CHAPTER_WRITING = 'CHAPTER_WRITING',
  EDITORIAL = 'EDITORIAL',
  FACT_CHECK = 'FACT_CHECK',
  QUALITY = 'QUALITY',
  READER_PERSONA = 'READER_PERSONA',
  REGENERATION = 'REGENERATION',
  EXPORT = 'EXPORT',
  SYSTEM = 'SYSTEM',
}

export enum PromptStatus {
  DRAFT = 'draft',
  ACTIVE = 'active',
  DEPRECATED = 'deprecated',
}

export interface PromptVariableDefinition {
  name: string;
  description: string;
  required: boolean;
  defaultValue?: string;
}

export interface PromptDefinition {
  promptId: string;
  name: string;
  category: PromptCategory;
  description: string;
  version: string;
  status: PromptStatus;
  supportedAiProviders: string[];
  supportedModels: string[];
  owner: string;
  createdDate: string;
  updatedDate: string;
  tags: string[];
  promptTemplate: string;
  variables: PromptVariableDefinition[];
  expectedOutputSchema: Record<string, unknown>;
  temperature: number;
  maxTokens: number;
  topP: number;
  frequencyPenalty: number;
  presencePenalty: number;
  qualityRules: string[];
  relatedApcDocuments: string[];
}

export interface RenderedPrompt {
  definition: PromptDefinition;
  prompt: string;
}

export interface PromptRegistryValidationResult {
  valid: boolean;
  errors: string[];
}

export type PromptVersionSelector = 'latest' | 'draft' | 'deprecated' | string;
