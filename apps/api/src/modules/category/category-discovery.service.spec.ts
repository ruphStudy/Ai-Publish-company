import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { PromptRegistryService } from '../../core/ai/prompt-registry/prompt-registry.service';
jest.mock('../background-jobs/background-job.service', () => ({ BackgroundJobService: class BackgroundJobService {} }));
import { CategoryDiscoveryService } from './category-discovery.service';
import { CategoryStatus } from './entities/category.entity';

function makeService(overrides: Partial<{
  repository: Record<string, jest.Mock>;
  ai: Record<string, jest.Mock>;
  settings: Record<string, jest.Mock>;
  jobs: Record<string, jest.Mock>;
}> = {}) {
  const repository = {
    findActiveHierarchy: jest.fn().mockResolvedValue([]),
    upsertDiscoveryCategory: jest.fn(async (input) => ({ ...input, _id: new Types.ObjectId() })),
    markAbsentDiscoveryCategories: jest.fn().mockResolvedValue(0),
    ...overrides.repository,
  };
  const ai = { generate: jest.fn(), ...overrides.ai };
  const settings = { effectiveValue: jest.fn().mockResolvedValue({ value: 30 }), ...overrides.settings };
  const jobs = { trigger: jest.fn().mockResolvedValue({ executionId: 'JEX-1' }), upsertSchedule: jest.fn().mockResolvedValue({ scheduleId: 'category-discovery-refresh' }), triggerDueSchedules: jest.fn().mockResolvedValue([{ executionId: 'JEX-DUE' }]), ...overrides.jobs };
  const executions = { findActive: jest.fn().mockResolvedValue(null), findLatest: jest.fn().mockResolvedValue(null), update: jest.fn() };
  return { service: new CategoryDiscoveryService(repository as never, ai as never, settings as never, jobs as never, executions as never, new PromptRegistryService()), repository, ai, settings, jobs };
}

function payload(rootCount = 50) {
  return JSON.stringify({
    market: 'US',
    language: 'en',
    categories: Array.from({ length: rootCount }, (_, index) => ({
      name: `Category ${index + 1}`,
      description: `Category ${index + 1}`,
      rank: index + 1,
      trendScore: 80,
      demandScore: 82,
      competitionScore: 40,
      opportunityScore: 84,
      confidence: 88,
      source: 'provider trend analysis',
      children: [{
        name: `Category ${index + 1} Sub`,
        description: 'Sub',
        rank: 1,
        trendScore: 77,
        demandScore: 78,
        competitionScore: 45,
        opportunityScore: 79,
        confidence: 85,
        children: [{
          name: `Category ${index + 1} Sub Deep`,
          description: 'Deep',
          rank: 1,
          trendScore: 75,
          demandScore: 76,
          competitionScore: 48,
          opportunityScore: 77,
          confidence: 83,
        }],
      }],
    })),
  });
}

describe('CategoryDiscoveryService', () => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalModel = process.env.OPENAI_MODEL;

  afterEach(() => {
    process.env.OPENAI_API_KEY = originalKey;
    process.env.OPENAI_MODEL = originalModel;
    jest.restoreAllMocks();
  });

  it('invokes the real configured AI provider and persists hierarchy', async () => {
    process.env.OPENAI_API_KEY = 'real-key';
    process.env.OPENAI_MODEL = 'gpt-real';
    const { service, ai, repository } = makeService({ ai: { generate: jest.fn().mockResolvedValue({ provider: 'openai', model: 'gpt-real', content: payload(), usage: { totalTokens: 100 } }) } });
    const result = await service.refresh({ market: 'US', language: 'en' });
    expect(ai.generate).toHaveBeenCalledTimes(1);
    expect(repository.upsertDiscoveryCategory).toHaveBeenCalledTimes(150);
    expect(result.rootCount).toBe(50);
    expect(result.subcategoryCount).toBe(50);
    expect(result.subSubcategoryCount).toBe(50);
  });

  it('fails clearly when provider is missing or mock configured', async () => {
    process.env.OPENAI_API_KEY = '';
    const { service } = makeService();
    await expect(service.refresh()).rejects.toBeInstanceOf(ForbiddenException);
    process.env.OPENAI_API_KEY = 'mock-key';
    await expect(service.refresh()).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects invalid provider output', async () => {
    process.env.OPENAI_API_KEY = 'real-key';
    const { service } = makeService({ ai: { generate: jest.fn().mockResolvedValue({ provider: 'openai', model: 'gpt-real', content: '{"categories":[]}' }) } });
    await expect(service.refresh()).rejects.toBeInstanceOf(BadRequestException);
  });

  it('normalizes duplicate root categories', async () => {
    const { service } = makeService();
    const parsed = (service as unknown as { validatePayload(content: string, market: string, language: string): { categories: Array<{ name: string }> } }).validatePayload(payload(51).replace('"Category 51"', '"Category 1"'), 'US', 'en');
    expect(new Set(parsed.categories.map((item) => item.name)).size).toBe(parsed.categories.length);
  });

  it('uses persisted interval for schedule registration and due scheduling', async () => {
    const { service, settings, jobs } = makeService({ settings: { effectiveValue: jest.fn().mockResolvedValue({ value: 45 }) } });
    await service.registerSchedule('user-1');
    expect(settings.effectiveValue).toHaveBeenCalledWith('categories.discovery_refresh_interval_days', {});
    expect(jobs.upsertSchedule.mock.calls[0][0].intervalMs).toBe(45 * 86_400_000);
    await service.refreshIfDue();
    expect(jobs.triggerDueSchedules).toHaveBeenCalled();
  });

  it('prevents overlapping refresh executions', async () => {
    process.env.OPENAI_API_KEY = 'real-key';
    let resolveGenerate: (value: unknown) => void = () => undefined;
    const { service } = makeService({ ai: { generate: jest.fn().mockImplementation(() => new Promise((resolve) => { resolveGenerate = resolve; })) } });
    const first = service.refresh();
    await expect(service.refresh()).rejects.toBeInstanceOf(BadRequestException);
    resolveGenerate({ provider: 'openai', model: 'gpt-real', content: payload() });
    await first;
  });

  it('retrieves user hierarchy from DB without invoking AI', async () => {
    const rootId = new Types.ObjectId();
    const childId = new Types.ObjectId();
    const { service, repository, ai } = makeService({ repository: { findActiveHierarchy: jest.fn().mockResolvedValue([{ _id: rootId, name: 'Root', slug: 'root', parentId: null, status: CategoryStatus.ACTIVE, displayOrder: 1, level: 0, rank: 1, trendScore: 90, demandScore: 90, opportunityScore: 90, createdAt: new Date(), updatedAt: new Date() }, { _id: childId, name: 'Child', slug: 'child', parentId: rootId, status: CategoryStatus.ACTIVE, displayOrder: 1, level: 1, rank: 1, trendScore: 80, demandScore: 80, opportunityScore: 80, createdAt: new Date(), updatedAt: new Date() }]) } });
    const tree = await service.activeHierarchy({ market: 'US', language: 'en' });
    expect(repository.findActiveHierarchy).toHaveBeenCalledWith('US', 'en');
    expect(ai.generate).not.toHaveBeenCalled();
    expect(tree[0].children).toHaveLength(1);
  });
});
