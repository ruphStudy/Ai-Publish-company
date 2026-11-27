import { Inject, Injectable, Optional } from '@nestjs/common';
import { PROMPT_DEFINITIONS } from './prompt-registry.definitions';
import {
  PromptDefinition,
  PromptRegistryValidationResult,
  PromptStatus,
  PromptVersionSelector,
  RenderedPrompt,
} from './prompt-registry.types';

const VERSION_PATTERN = /^v(\d+)(?:\.(\d+))?(?:\.(\d+))?$/i;
export const PROMPT_REGISTRY_DEFINITIONS = Symbol('PROMPT_REGISTRY_DEFINITIONS');

@Injectable()
export class PromptRegistryService {
  private readonly definitions: readonly PromptDefinition[];

  constructor(
    @Optional() @Inject(PROMPT_REGISTRY_DEFINITIONS) definitions?: readonly PromptDefinition[],
  ) {
    const resolvedDefinitions = definitions ?? PROMPT_DEFINITIONS;
    const validation = this.validate(resolvedDefinitions);
    if (!validation.valid) throw new Error(`Invalid prompt registry: ${validation.errors.join('; ')}`);
    this.definitions = resolvedDefinitions.map((definition) => this.freezeDefinition(definition));
  }

  getPrompt(promptId: string, version: PromptVersionSelector = 'latest'): PromptDefinition {
    if (version === 'latest') return this.getLatest(promptId);
    if (version === 'draft') return this.getByStatus(promptId, PromptStatus.DRAFT);
    if (version === 'deprecated') return this.getByStatus(promptId, PromptStatus.DEPRECATED);
    return this.getVersion(promptId, version);
  }

  getLatest(promptId: string): PromptDefinition {
    const candidates = this.byId(promptId).filter((definition) => definition.status === PromptStatus.ACTIVE);
    if (!candidates.length) throw new Error(`No active prompt found for ${promptId}`);
    return [...candidates].sort((left, right) => this.compareVersions(right.version, left.version))[0];
  }

  getVersion(promptId: string, version: string): PromptDefinition {
    const definition = this.byId(promptId).find((candidate) => candidate.version === version);
    if (!definition) throw new Error(`Prompt ${promptId} version ${version} was not found`);
    return definition;
  }

  listByCategory(category: PromptDefinition['category']): PromptDefinition[] {
    return this.definitions.filter((definition) => definition.category === category).slice();
  }

  listByTag(tag: string): PromptDefinition[] {
    const normalized = tag.trim().toLowerCase();
    return this.definitions.filter((definition) => definition.tags.some((value) => value.toLowerCase() === normalized)).slice();
  }

  render(promptId: string, variables: Record<string, unknown>, version: PromptVersionSelector = 'latest'): RenderedPrompt {
    const definition = this.getPrompt(promptId, version);
    const missing = definition.variables
      .filter((variable) => variable.required && variable.defaultValue === undefined && (variables[variable.name] === undefined || variables[variable.name] === null))
      .map((variable) => variable.name);
    if (missing.length) throw new Error(`Prompt ${promptId}@${definition.version} is missing variables: ${missing.join(', ')}`);

    const prompt = definition.promptTemplate.replace(/{{\s*([A-Za-z0-9_]+)\s*}}/g, (_match, name: string) => {
      const variable = definition.variables.find((candidate) => candidate.name === name);
      const value = variables[name] ?? variable?.defaultValue;
      if (value === undefined || value === null) return '';
      return typeof value === 'string' ? value : JSON.stringify(value);
    });
    return { definition, prompt };
  }

  validate(definitions: readonly PromptDefinition[] = this.definitions ?? []): PromptRegistryValidationResult {
    const errors: string[] = [];
    const versions = new Set<string>();
    for (const [index, definition] of definitions.entries()) {
      const location = definition?.promptId ? `${definition.promptId}@${definition.version}` : `definition[${index}]`;
      const requiredStrings: Array<[string, unknown]> = [
        ['promptId', definition?.promptId], ['name', definition?.name], ['description', definition?.description],
        ['version', definition?.version], ['owner', definition?.owner], ['createdDate', definition?.createdDate],
        ['updatedDate', definition?.updatedDate], ['promptTemplate', definition?.promptTemplate],
      ];
      for (const [field, value] of requiredStrings) if (typeof value !== 'string' || !value.trim()) errors.push(`${location} is missing ${field}`);
      const key = `${definition?.promptId}::${definition?.version}`;
      if (versions.has(key)) errors.push(`Duplicate prompt version ${key}`);
      versions.add(key);
      if (!Object.values(PromptStatus).includes(definition?.status)) errors.push(`${location} has invalid status`);
      if (!definition?.category) errors.push(`${location} is missing category`);
      if (!Array.isArray(definition?.supportedAiProviders) || !definition.supportedAiProviders.length) errors.push(`${location} is missing supported providers`);
      if (!Array.isArray(definition?.supportedModels) || !definition.supportedModels.length) errors.push(`${location} is missing supported models`);
      if (!Array.isArray(definition?.tags)) errors.push(`${location} has invalid tags`);
      if (!Array.isArray(definition?.variables)) errors.push(`${location} has invalid variables`);
      if (!Array.isArray(definition?.qualityRules) || !definition.qualityRules.length) errors.push(`${location} is missing quality rules`);
      if (!Array.isArray(definition?.relatedApcDocuments) || !definition.relatedApcDocuments.length) errors.push(`${location} is missing APC traceability`);
      if (!this.validSchema(definition?.expectedOutputSchema)) errors.push(`${location} has invalid expected output schema`);
      if (!this.validNumber(definition?.temperature, 0, 2)) errors.push(`${location} has invalid temperature`);
      if (!this.validNumber(definition?.maxTokens, 1, Number.MAX_SAFE_INTEGER)) errors.push(`${location} has invalid maxTokens`);
      if (!this.validNumber(definition?.topP, 0, 1)) errors.push(`${location} has invalid topP`);
      if (!this.validNumber(definition?.frequencyPenalty, -2, 2)) errors.push(`${location} has invalid frequencyPenalty`);
      if (!this.validNumber(definition?.presencePenalty, -2, 2)) errors.push(`${location} has invalid presencePenalty`);
      const declared = new Set((definition?.variables ?? []).map((variable) => variable.name));
      const referenced = [...(definition?.promptTemplate ?? '').matchAll(/{{\s*([A-Za-z0-9_]+)\s*}}/g)].map((match) => match[1]);
      for (const variable of referenced) if (!declared.has(variable)) errors.push(`${location} uses undeclared variable ${variable}`);
    }
    return { valid: errors.length === 0, errors };
  }

  private byId(promptId: string): readonly PromptDefinition[] {
    const definitions = this.definitions.filter((definition) => definition.promptId === promptId);
    if (!definitions.length) throw new Error(`Prompt ${promptId} was not found`);
    return definitions;
  }

  private getByStatus(promptId: string, status: PromptStatus): PromptDefinition {
    const candidates = this.byId(promptId).filter((definition) => definition.status === status);
    if (!candidates.length) throw new Error(`No ${status} prompt found for ${promptId}`);
    return [...candidates].sort((left, right) => this.compareVersions(right.version, left.version))[0];
  }

  private compareVersions(left: string, right: string): number {
    const leftMatch = VERSION_PATTERN.exec(left);
    const rightMatch = VERSION_PATTERN.exec(right);
    if (!leftMatch || !rightMatch) return left.localeCompare(right);
    for (let index = 1; index <= 3; index += 1) {
      const difference = Number(leftMatch[index] ?? 0) - Number(rightMatch[index] ?? 0);
      if (difference) return difference;
    }
    return 0;
  }

  private validSchema(schema: unknown): schema is Record<string, unknown> {
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return false;
    const type = (schema as Record<string, unknown>).type;
    return type === 'object' || type === 'array' || type === 'string';
  }

  private validNumber(value: unknown, minimum: number, maximum: number): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum;
  }

  private freezeDefinition(definition: PromptDefinition): PromptDefinition {
    return Object.freeze({
      ...definition,
      supportedAiProviders: Object.freeze([...definition.supportedAiProviders]),
      supportedModels: Object.freeze([...definition.supportedModels]),
      tags: Object.freeze([...definition.tags]),
      variables: Object.freeze(definition.variables.map((variable) => Object.freeze({ ...variable }))),
      expectedOutputSchema: Object.freeze({ ...definition.expectedOutputSchema }),
      qualityRules: Object.freeze([...definition.qualityRules]),
      relatedApcDocuments: Object.freeze([...definition.relatedApcDocuments]),
    }) as PromptDefinition;
  }
}
