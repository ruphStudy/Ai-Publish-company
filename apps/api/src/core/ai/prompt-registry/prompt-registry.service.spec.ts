import { PromptRegistryService } from './prompt-registry.service';
import { PromptCategory, PromptDefinition, PromptStatus } from './prompt-registry.types';

const prompt = (overrides: Partial<PromptDefinition> = {}): PromptDefinition => ({
  promptId: 'test.prompt',
  name: 'Test Prompt',
  category: PromptCategory.RESEARCH,
  description: 'A prompt used to verify registry behavior.',
  version: 'v1',
  status: PromptStatus.ACTIVE,
  supportedAiProviders: ['openai'],
  supportedModels: ['gpt-5'],
  owner: 'APC Test',
  createdDate: '2026-08-02T00:00:00.000Z',
  updatedDate: '2026-08-02T00:00:00.000Z',
  tags: ['research', 'test'],
  promptTemplate: 'Research {{topic}}',
  variables: [{ name: 'topic', description: 'Topic', required: true }],
  expectedOutputSchema: { type: 'object', properties: { summary: { type: 'string' } } },
  temperature: 0.2,
  maxTokens: 1_000,
  topP: 1,
  frequencyPenalty: 0,
  presencePenalty: 0,
  qualityRules: ['Return valid output.'],
  relatedApcDocuments: ['APC-Q-003'],
  ...overrides,
});

describe('PromptRegistryService', () => {
  it('loads the production prompt catalog without validation errors', () => {
    const registry = new PromptRegistryService();
    expect(registry.validate()).toEqual({ valid: true, errors: [] });
  });

  it('looks up and renders a registered prompt', () => {
    const registry = new PromptRegistryService([prompt()]);
    expect(registry.getPrompt('test.prompt').version).toBe('v1');
    expect(registry.render('test.prompt', { topic: 'AI publishing' }).prompt).toBe('Research AI publishing');
  });

  it('selects explicit, latest, draft, and deprecated versions', () => {
    const registry = new PromptRegistryService([
      prompt(),
      prompt({ version: 'v2', updatedDate: '2026-08-03T00:00:00.000Z' }),
      prompt({ version: 'v3', status: PromptStatus.DRAFT }),
      prompt({ version: 'v0', status: PromptStatus.DEPRECATED }),
    ]);
    expect(registry.getVersion('test.prompt', 'v1').version).toBe('v1');
    expect(registry.getLatest('test.prompt').version).toBe('v2');
    expect(registry.getPrompt('test.prompt', 'latest').version).toBe('v2');
    expect(registry.getPrompt('test.prompt', 'draft').version).toBe('v3');
    expect(registry.getPrompt('test.prompt', 'deprecated').version).toBe('v0');
  });

  it('detects missing variables and missing metadata', () => {
    const registry = new PromptRegistryService([prompt()]);
    expect(() => registry.render('test.prompt', {})).toThrow('missing variables: topic');
    const result = registry.validate([prompt({ owner: '', expectedOutputSchema: {} })]);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(expect.arrayContaining([
      expect.stringContaining('missing owner'),
      expect.stringContaining('invalid expected output schema'),
    ]));
  });

  it('detects duplicate prompt versions', () => {
    const registry = new PromptRegistryService([prompt()]);
    const result = registry.validate([prompt(), prompt()]);
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Duplicate prompt version test.prompt::v1');
  });

  it('filters by category and tag', () => {
    const registry = new PromptRegistryService([
      prompt(),
      prompt({ promptId: 'quality.prompt', category: PromptCategory.QUALITY, tags: ['quality'], promptTemplate: 'Check {{topic}}' }),
    ]);
    expect(registry.listByCategory(PromptCategory.RESEARCH).map((item) => item.promptId)).toEqual(['test.prompt']);
    expect(registry.listByTag('QUALITY').map((item) => item.promptId)).toEqual(['quality.prompt']);
  });
});
