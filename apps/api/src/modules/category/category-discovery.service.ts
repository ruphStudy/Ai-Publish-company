import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { OpenAiClientService } from '../../core/ai/openai-client.service';
import { BackgroundJobService } from '../background-jobs/background-job.service';
import { JobExecutionRepository } from '../background-jobs/background-job.repository';
import { JobExecution, JobExecutionStatus, JobFailureCategory, JobOverlapPolicy, JobScheduleType } from '../background-jobs/entities/background-job.entity';
import { SettingsService } from '../settings/settings.service';
import { CategoryRepository } from './category.repository';
import { Category, CategoryStatus } from './entities/category.entity';

type DiscoveredNode = { name: string; description?: string; rank: number; trendScore: number; demandScore: number; competitionScore: number; opportunityScore: number; confidence: number; source?: string };
type DiscoveryCheckpoint = { stage?: 'ROOTS' | 'SUBCATEGORIES' | 'TOPICS' | 'COMPLETED'; market?: string; language?: string; provider?: string; model?: string; roots?: Array<DiscoveredNode & { id?: string; slug?: string }>; subcategories?: Record<string, Array<DiscoveredNode & { id?: string; slug?: string }>>; topics?: Record<string, Array<DiscoveredNode & { id?: string; slug?: string }>>; completedSubcategoryRootIds?: string[]; completedTopicSubcategoryIds?: string[]; seenSlugs?: string[]; lastError?: string | null };
export type CategoryDiscoveryStatus = { status: 'NEVER_RUN' | 'READY' | 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'DEAD_LETTERED' | 'CANCELLED'; progress: number; currentStage: string | null; checkpointSummary: Record<string, unknown>; lastRefreshAt: Date | null; nextRefreshAt: Date | null; refreshIntervalDays: number; lastFailureReason: string | null; latestExecutionId: string | null; startedAt: Date | null; completedAt: Date | null; retryAvailable: boolean };

const SYSTEM_USER_ID = new Types.ObjectId('000000000000000000000001');
const REFRESH_SETTING = 'categories.discovery_refresh_interval_days';
export const CATEGORY_DISCOVERY_JOB_KEY = 'categories.discovery.refresh';
export const CATEGORY_DISCOVERY_SCHEDULE_ID = 'category-discovery-refresh';

@Injectable()
export class CategoryDiscoveryService {
  private running = false;
  private activeExecutionId: string | null = null;
  private lastRefreshAt: Date | null = null;
  private lastFailureReason: string | null = null;

  constructor(
    private readonly repository: CategoryRepository,
    private readonly ai: OpenAiClientService,
    private readonly settings: SettingsService,
    private readonly jobs: BackgroundJobService,
    private readonly executions: JobExecutionRepository,
  ) {}

  async activeHierarchy(query: { market?: string; language?: string }) {
    const categories = await this.repository.findActiveHierarchy(query.market, query.language);
    return this.toTree(categories, false);
  }

  async adminHierarchy(query: { market?: string; language?: string }) {
    return { status: await this.status(query), data: this.toTree(await this.repository.findActiveHierarchy(query.market, query.language), true) };
  }

  async status(query: { market?: string; language?: string } = {}): Promise<CategoryDiscoveryStatus> {
    const intervalDays = await this.refreshIntervalDays();
    const execution = await this.latestExecution(query.market ?? 'US', query.language ?? 'en');
    const lastSuccessful = await this.executions.findLatest({ jobKey: CATEGORY_DISCOVERY_JOB_KEY, entityId: `${query.market ?? 'US'}:${query.language ?? 'en'}`, status: JobExecutionStatus.SUCCEEDED });
    const resolved = execution ? await this.resolveStaleExecution(execution) : null;
    const lastRefreshAt = (resolved?.status === JobExecutionStatus.SUCCEEDED ? resolved.completedAt : null) ?? lastSuccessful?.completedAt ?? this.lastRefreshAt;
    const nextRefreshAt = lastRefreshAt ? new Date(lastRefreshAt.getTime() + intervalDays * 86_400_000) : null;
    const status = this.mapExecutionStatus(resolved);
    const checkpoint = this.discoveryCheckpoint(resolved);
    const retryAvailable = Boolean(resolved && [JobExecutionStatus.FAILED, JobExecutionStatus.DEAD_LETTERED, JobExecutionStatus.TIMED_OUT, JobExecutionStatus.CANCELLED].includes(resolved.status));
    return {
      status,
      progress: resolved?.progress ?? 0,
      currentStage: checkpoint.stage ?? null,
      checkpointSummary: this.checkpointSummary(checkpoint),
      lastRefreshAt,
      nextRefreshAt,
      refreshIntervalDays: intervalDays,
      lastFailureReason: resolved?.errorMessage ?? this.lastFailureReason,
      latestExecutionId: resolved?.executionId ?? null,
      startedAt: resolved?.startedAt ?? null,
      completedAt: resolved?.completedAt ?? null,
      retryAvailable,
    };
  }

  async enqueueRefresh(options: { market?: string; language?: string; requestedBy?: string } = {}) {
    const market = options.market ?? 'US';
    const language = options.language ?? 'en';
    await this.resolveStaleLatest(market, language);
    const active = await this.executions.findActive({ jobKey: CATEGORY_DISCOVERY_JOB_KEY, entityId: `${market}:${language}` });
    if (active) throw new BadRequestException('Category discovery refresh is already running for this market and language');
    await this.registerSchedule(options.requestedBy);
    return this.jobs.trigger({
      jobKey: CATEGORY_DISCOVERY_JOB_KEY,
      payload: { market, language },
      providerKey: 'openai',
      entityType: 'category-discovery',
      entityId: `${market}:${language}`,
      idempotencyKey: `category-discovery:${market}:${language}:${Date.now()}`,
    }, options.requestedBy);
  }

  async registerSchedule(userId?: string) {
    const intervalDays = await this.refreshIntervalDays();
    return this.jobs.upsertSchedule({
      scheduleId: CATEGORY_DISCOVERY_SCHEDULE_ID,
      jobKey: CATEGORY_DISCOVERY_JOB_KEY,
      name: 'AI category discovery refresh',
      type: JobScheduleType.INTERVAL,
      intervalMs: intervalDays * 86_400_000,
      overlapPolicy: JobOverlapPolicy.SINGLE_ACTIVE_EXECUTION,
      payload: { market: 'US', language: 'en' },
      providerKey: 'openai',
    }, userId);
  }

  async refreshIfDue() {
    await this.registerSchedule();
    return this.jobs.triggerDueSchedules();
  }

  async retryLatest(options: { market?: string; language?: string; requestedBy?: string } = {}) {
    const market = options.market ?? 'US';
    const language = options.language ?? 'en';
    await this.resolveStaleLatest(market, language);
    const active = await this.executions.findActive({ jobKey: CATEGORY_DISCOVERY_JOB_KEY, entityId: `${market}:${language}` });
    if (active) throw new BadRequestException('Category discovery refresh is already running for this market and language');
    const latest = await this.latestExecution(market, language);
    if (!latest || ![JobExecutionStatus.FAILED, JobExecutionStatus.DEAD_LETTERED, JobExecutionStatus.TIMED_OUT, JobExecutionStatus.CANCELLED].includes(latest.status)) {
      return this.enqueueRefresh({ market, language, requestedBy: options.requestedBy });
    }
    return this.jobs.retry(latest.executionId, options.requestedBy);
  }

  async refresh(options: { market?: string; language?: string; requestedBy?: string; executionId?: string; checkpoint?: Record<string, unknown>; onCheckpoint?: (checkpoint: Record<string, unknown>, progress?: number) => Promise<void> } = {}) {
    if (this.running && this.activeExecutionId && this.activeExecutionId !== options.executionId) throw new BadRequestException('Category discovery refresh is already running');
    this.assertProviderConfigured();
    this.running = true;
    this.activeExecutionId = options.executionId ?? this.activeExecutionId;
    const startedAt = Date.now();
    const market = options.market ?? 'US';
    const language = options.language ?? 'en';
    const userId = options.requestedBy && Types.ObjectId.isValid(options.requestedBy) ? new Types.ObjectId(options.requestedBy) : SYSTEM_USER_ID;
    const checkpoint = this.restoreCheckpoint(options.checkpoint, market, language);
    const seenSlugs = new Set(checkpoint.seenSlugs ?? []);
    try {
      const provider = checkpoint.provider ?? 'openai';
      const model = checkpoint.model ?? this.model();
      checkpoint.provider = provider;
      checkpoint.model = model;

      await options.onCheckpoint?.({ ...checkpoint, stage: checkpoint.stage ?? 'STARTING' }, Math.max(5, Number(options.checkpoint?.progress ?? 0)));

      if (checkpoint.stage !== 'SUBCATEGORIES' && checkpoint.stage !== 'TOPICS' && checkpoint.stage !== 'COMPLETED') {
        await options.onCheckpoint?.({ ...checkpoint, stage: 'ROOTS' }, 10);
        const roots = await this.discoverRoots(market, language);
        checkpoint.roots = [];
        for (const root of roots) {
          const record = await this.upsert(root, { parentId: null, level: 0, market, language, provider, model, userId, startedAt });
          seenSlugs.add(record.slug);
          checkpoint.roots.push({ ...root, id: String(record._id), slug: record.slug });
        }
        checkpoint.stage = 'SUBCATEGORIES';
        checkpoint.seenSlugs = [...seenSlugs];
        await options.onCheckpoint?.(checkpoint, 25);
      }

      checkpoint.subcategories ??= {};
      checkpoint.completedSubcategoryRootIds ??= [];
      for (const batch of this.batches((checkpoint.roots ?? []).filter((root) => root.id && !checkpoint.completedSubcategoryRootIds?.includes(root.id)), this.subcategoryBatchSize())) {
        await options.onCheckpoint?.({ ...checkpoint, stage: 'SUBCATEGORIES' }, this.discoveryProgress(checkpoint, 'SUBCATEGORIES'));
        for (const root of batch) {
          const children = await this.discoverChildren({ market, language, parentName: root.name, parentLevel: 'root category', childLevel: 'subcategories', desiredCount: this.subcategoriesPerRoot() });
          checkpoint.subcategories[root.id!] = [];
          for (const child of children) {
            const record = await this.upsert(child, { parentId: new Types.ObjectId(root.id), level: 1, market, language, provider, model, userId, startedAt });
            seenSlugs.add(record.slug);
            checkpoint.subcategories[root.id!].push({ ...child, id: String(record._id), slug: record.slug });
          }
          checkpoint.completedSubcategoryRootIds.push(root.id!);
        }
        checkpoint.stage = 'TOPICS';
        checkpoint.seenSlugs = [...seenSlugs];
        await options.onCheckpoint?.(checkpoint, this.discoveryProgress(checkpoint, 'SUBCATEGORIES'));
      }

      checkpoint.topics ??= {};
      checkpoint.completedTopicSubcategoryIds ??= [];
      const subcategories = Object.values(checkpoint.subcategories ?? {}).flat().filter((subcategory) => subcategory.id && !checkpoint.completedTopicSubcategoryIds?.includes(subcategory.id));
      for (const batch of this.batches(subcategories, this.topicBatchSize())) {
        await options.onCheckpoint?.({ ...checkpoint, stage: 'TOPICS' }, this.discoveryProgress(checkpoint, 'TOPICS'));
        for (const subcategory of batch) {
          const topics = await this.discoverChildren({ market, language, parentName: subcategory.name, parentLevel: 'subcategory', childLevel: 'topics', desiredCount: this.topicsPerSubcategory() });
          checkpoint.topics[subcategory.id!] = [];
          for (const topic of topics) {
            const record = await this.upsert(topic, { parentId: new Types.ObjectId(subcategory.id), level: 2, market, language, provider, model, userId, startedAt });
            seenSlugs.add(record.slug);
            checkpoint.topics[subcategory.id!].push({ ...topic, id: String(record._id), slug: record.slug });
          }
          checkpoint.completedTopicSubcategoryIds.push(subcategory.id!);
        }
        checkpoint.seenSlugs = [...seenSlugs];
        await options.onCheckpoint?.(checkpoint, this.discoveryProgress(checkpoint, 'TOPICS'));
      }

      await options.onCheckpoint?.({ ...checkpoint, stage: 'FINALIZING' }, 95);
      const staleUpdated = await this.repository.markAbsentDiscoveryCategories([...seenSlugs], Number(process.env.CATEGORY_DISCOVERY_INACTIVE_AFTER_ABSENCES ?? 3));
      checkpoint.stage = 'COMPLETED';
      checkpoint.seenSlugs = [...seenSlugs];
      checkpoint.lastError = null;
      await options.onCheckpoint?.(checkpoint, 100);
      this.lastRefreshAt = new Date();
      this.lastFailureReason = null;
      return { status: 'COMPLETED', provider, model, market, language, rootCount: checkpoint.roots?.length ?? 0, subcategoryCount: Object.values(checkpoint.subcategories ?? {}).flat().length, subSubcategoryCount: Object.values(checkpoint.topics ?? {}).flat().length, staleUpdated, durationMs: Date.now() - startedAt, executionId: options.executionId ?? null };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Category discovery failed';
      checkpoint.lastError = this.safeError(message);
      await options.onCheckpoint?.(checkpoint, undefined);
      this.lastFailureReason = checkpoint.lastError;
      throw error;
    } finally {
      this.running = false;
      if (!options.executionId || this.activeExecutionId === options.executionId) this.activeExecutionId = null;
    }
  }

  private async discoverRoots(market: string, language: string) {
    const rootCount = this.rootCount();
    return this.validateNodes(await this.requestJson(`Return strict JSON only. Discover ${rootCount} current high-opportunity root book-market categories for market ${market}, language ${language}. Do not include children. Schema: {"categories":[{"name":"string","description":"string","rank":1,"trendScore":0-100,"demandScore":0-100,"competitionScore":0-100,"opportunityScore":0-100,"confidence":0-100,"source":"brief provenance"}]}`), rootCount, 0);
  }

  private async latestExecution(market: string, language: string) {
    return this.executions.findLatest({ jobKey: CATEGORY_DISCOVERY_JOB_KEY, entityId: `${market}:${language}` });
  }

  private async resolveStaleLatest(market: string, language: string) {
    const latest = await this.latestExecution(market, language);
    return latest ? this.resolveStaleExecution(latest) : null;
  }

  private async resolveStaleExecution(execution: JobExecution) {
    if (!this.isStaleRunning(execution)) return execution;
    const exhausted = execution.attemptCount >= execution.maxAttempts;
    return this.executions.update(execution.executionId, {
      status: exhausted ? JobExecutionStatus.DEAD_LETTERED : JobExecutionStatus.FAILED,
      deadLetter: exhausted,
      failureCategory: JobFailureCategory.TIMEOUT,
      errorCode: 'STALE_RUNNING_EXECUTION',
      errorMessage: 'Category discovery execution stopped updating progress and was marked stale.',
      completedAt: new Date(),
    });
  }

  private isStaleRunning(execution: JobExecution) {
    if (execution.status !== JobExecutionStatus.RUNNING) return false;
    const thresholdMs = Number(process.env.CATEGORY_DISCOVERY_STALE_RUNNING_MS ?? 300000);
    const timeoutMs = Number(execution.timeoutMs ?? process.env.CATEGORY_DISCOVERY_JOB_TIMEOUT_MS ?? 900000);
    const lastUpdate = new Date(execution.updatedAt ?? execution.startedAt ?? execution.createdAt).getTime();
    const startedAt = new Date(execution.startedAt ?? execution.createdAt).getTime();
    return Date.now() - lastUpdate > thresholdMs || Date.now() - startedAt > timeoutMs;
  }

  private mapExecutionStatus(execution: JobExecution | null | undefined): CategoryDiscoveryStatus['status'] {
    if (!execution) return this.lastFailureReason ? 'FAILED' : this.lastRefreshAt ? 'READY' : 'NEVER_RUN';
    if ([JobExecutionStatus.PENDING, JobExecutionStatus.SCHEDULED, JobExecutionStatus.QUEUED].includes(execution.status)) return 'QUEUED';
    if ([JobExecutionStatus.RUNNING, JobExecutionStatus.RETRYING].includes(execution.status)) return 'RUNNING';
    if (execution.status === JobExecutionStatus.SUCCEEDED) return 'COMPLETED';
    if (execution.status === JobExecutionStatus.DEAD_LETTERED) return 'DEAD_LETTERED';
    if (execution.status === JobExecutionStatus.CANCELLED) return 'CANCELLED';
    if ([JobExecutionStatus.FAILED, JobExecutionStatus.TIMED_OUT].includes(execution.status)) return 'FAILED';
    return this.lastFailureReason ? 'FAILED' : 'NEVER_RUN';
  }

  private discoveryCheckpoint(execution: JobExecution | null | undefined): DiscoveryCheckpoint {
    const checkpoint = execution?.checkpoint;
    return checkpoint && typeof checkpoint === 'object' ? checkpoint as DiscoveryCheckpoint : {};
  }

  private checkpointSummary(checkpoint: DiscoveryCheckpoint) {
    return {
      roots: checkpoint.roots?.length ?? 0,
      completedSubcategoryBatches: checkpoint.completedSubcategoryRootIds?.length ?? 0,
      completedTopicBatches: checkpoint.completedTopicSubcategoryIds?.length ?? 0,
      seenCategories: checkpoint.seenSlugs?.length ?? 0,
      lastError: checkpoint.lastError ?? null,
    };
  }

  private discoveryProgress(checkpoint: DiscoveryCheckpoint, stage: 'SUBCATEGORIES' | 'TOPICS') {
    if (stage === 'SUBCATEGORIES') {
      const total = Math.max(1, checkpoint.roots?.length ?? 1);
      return Math.min(55, 25 + Math.round(((checkpoint.completedSubcategoryRootIds?.length ?? 0) / total) * 30));
    }
    const total = Math.max(1, Object.values(checkpoint.subcategories ?? {}).flat().length);
    return Math.min(90, 55 + Math.round(((checkpoint.completedTopicSubcategoryIds?.length ?? 0) / total) * 35));
  }

  private async discoverChildren(input: { market: string; language: string; parentName: string; parentLevel: string; childLevel: string; desiredCount: number }) {
    return this.validateNodes(await this.requestJson(`Return strict JSON only. For ${input.market}/${input.language}, list ${input.desiredCount} current high-opportunity ${input.childLevel} under ${input.parentLevel} "${input.parentName}" for nonfiction book publishing. Schema: {"categories":[{"name":"string","description":"string","rank":1,"trendScore":0-100,"demandScore":0-100,"competitionScore":0-100,"opportunityScore":0-100,"confidence":0-100,"source":"brief provenance"}]}`), 1, input.childLevel === 'topics' ? 2 : 1).slice(0, input.desiredCount);
  }

  private async requestJson(prompt: string) {
    const response = await this.ai.generate({ apiKey: process.env.OPENAI_API_KEY, baseUrl: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1', model: this.model(), timeoutMs: this.requestTimeoutMs(), prompt });
    return response.content;
  }

  private validateNodes(content: string, minimum: number, level: number) {
    let parsed: unknown;
    try { parsed = JSON.parse(content.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '')); } catch { throw new BadRequestException('Category discovery provider returned invalid JSON'); }
    if (!parsed || typeof parsed !== 'object') throw new BadRequestException('Category discovery provider returned malformed payload');
    const categories = Array.isArray((parsed as { categories?: unknown }).categories) ? (parsed as { categories: unknown[] }).categories : [];
    const normalized = this.dedupe(categories.map((node, index) => this.normalizeNode(node, index + 1, level)));
    if (normalized.length < minimum) throw new BadRequestException(`Category discovery returned fewer than ${minimum} valid categories`);
    return normalized;
  }

  private normalizeNode(node: unknown, fallbackRank: number, level: number): DiscoveredNode {
    if (!node || typeof node !== 'object') throw new BadRequestException('Category discovery node is malformed');
    const value = node as Record<string, unknown>;
    const name = typeof value.name === 'string' ? this.cleanName(value.name) : '';
    if (!name) throw new BadRequestException('Category discovery node is missing a name');
    const score = (key: string, fallback: number) => Math.min(100, Math.max(0, Number(value[key] ?? fallback)));
    return { name, description: typeof value.description === 'string' ? value.description.trim().slice(0, 500) : `${name} book category.`, rank: Math.max(1, Number(value.rank ?? fallbackRank)), trendScore: score('trendScore', 75 - level * 5), demandScore: score('demandScore', 75 - level * 5), competitionScore: score('competitionScore', 50), opportunityScore: score('opportunityScore', 75 - level * 5), confidence: score('confidence', 75), source: typeof value.source === 'string' ? value.source.slice(0, 200) : 'ai-provider' };
  }

  private dedupe(nodes: DiscoveredNode[]) {
    const seen = new Set<string>();
    return nodes.filter((node) => {
      const key = this.slug(node.name);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((left, right) => left.rank - right.rank || right.opportunityScore - left.opportunityScore);
  }

  private async upsert(category: DiscoveredNode, context: { parentId: Types.ObjectId | null; level: number; market: string; language: string; provider: string; model: string; userId: Types.ObjectId; startedAt: number }) {
    const discoveredAt = new Date();
    return this.repository.upsertDiscoveryCategory({ name: category.name, slug: this.slug(category.name, context.parentId ? String(context.parentId).slice(-6) : undefined), description: category.description ?? null, parentId: context.parentId, displayOrder: category.rank, level: context.level, rank: category.rank, trendScore: category.trendScore, demandScore: category.demandScore, competitionScore: category.competitionScore, opportunityScore: category.opportunityScore, source: 'ai-discovery', market: context.market, language: context.language, firstDiscoveredAt: discoveredAt, lastDiscoveredAt: discoveredAt, lastVerifiedAt: discoveredAt, confidence: category.confidence, absenceCount: 0, provider: context.provider, model: context.model, status: CategoryStatus.ACTIVE, discoveryMetadata: { provenance: category.source ?? 'ai-provider', refreshStartedAt: new Date(context.startedAt).toISOString(), manualOverride: false }, createdBy: context.userId, updatedBy: context.userId } as Partial<Category> & { name: string; slug: string; displayOrder: number });
  }

  private toTree(categories: Category[], includeAdminMetadata: boolean) {
    const nodes = categories.map((category) => ({ id: String(category._id), name: category.name, slug: category.slug, description: category.description ?? null, parentId: category.parentId ? String(category.parentId) : null, displayOrder: category.displayOrder, status: category.status, icon: category.icon ?? null, color: category.color ?? null, level: category.level, rank: category.rank, trendScore: category.trendScore, demandScore: category.demandScore, competitionScore: includeAdminMetadata ? category.competitionScore : undefined, opportunityScore: category.opportunityScore, market: category.market, language: category.language, firstDiscoveredAt: includeAdminMetadata ? category.firstDiscoveredAt : undefined, lastDiscoveredAt: category.lastDiscoveredAt, lastVerifiedAt: category.lastVerifiedAt, confidence: includeAdminMetadata ? category.confidence : undefined, createdAt: category.createdAt, updatedAt: category.updatedAt, children: [] as Array<Record<string, unknown>> }));
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const roots: typeof nodes = [];
    for (const node of nodes) node.parentId && byId.has(node.parentId) ? byId.get(node.parentId)?.children.push(node) : roots.push(node);
    return roots;
  }

  private restoreCheckpoint(input: Record<string, unknown> | undefined, market: string, language: string): DiscoveryCheckpoint {
    const source = (input?.resumeCheckpoint && typeof input.resumeCheckpoint === 'object' ? input.resumeCheckpoint : input) as DiscoveryCheckpoint | undefined;
    return { market, language, roots: [], subcategories: {}, topics: {}, completedSubcategoryRootIds: [], completedTopicSubcategoryIds: [], seenSlugs: [], ...(source ?? {}) };
  }

  private async refreshIntervalDays() {
    const resolved = await this.settings.effectiveValue(REFRESH_SETTING, {});
    return Math.min(90, Math.max(15, Number(resolved.value ?? 30)));
  }

  private assertProviderConfigured() {
    if (!process.env.OPENAI_API_KEY || process.env.OPENAI_API_KEY.toLowerCase().includes('mock')) throw new ForbiddenException('Real AI category discovery provider is not configured');
  }

  private model() {
    return process.env.CATEGORY_DISCOVERY_OPENAI_MODEL ?? (process.env.OPENAI_MODEL && !process.env.OPENAI_MODEL.toLowerCase().includes('mock') ? process.env.OPENAI_MODEL : 'gpt-5');
  }

  private requestTimeoutMs() {
    return Math.min(Number(process.env.CATEGORY_DISCOVERY_REQUEST_TIMEOUT_MS ?? 240000), Number(process.env.CATEGORY_DISCOVERY_JOB_TIMEOUT_MS ?? 840000));
  }

  private rootCount() { return Number(process.env.CATEGORY_DISCOVERY_ROOT_COUNT ?? 12); }
  private subcategoriesPerRoot() { return Number(process.env.CATEGORY_DISCOVERY_SUBCATEGORIES_PER_ROOT ?? 3); }
  private topicsPerSubcategory() { return Number(process.env.CATEGORY_DISCOVERY_TOPICS_PER_SUBCATEGORY ?? 3); }
  private subcategoryBatchSize() { return Number(process.env.CATEGORY_DISCOVERY_SUBCATEGORY_BATCH_SIZE ?? 4); }
  private topicBatchSize() { return Number(process.env.CATEGORY_DISCOVERY_TOPIC_BATCH_SIZE ?? 4); }
  private batches<T>(items: T[], size: number) { return Array.from({ length: Math.ceil(items.length / Math.max(1, size)) }, (_, index) => items.slice(index * Math.max(1, size), index * Math.max(1, size) + Math.max(1, size))); }
  private cleanName(value: string) { return value.trim().replace(/\s+/g, ' ').replace(/runtime|test|fixture|mock/gi, '').trim().slice(0, 100); }
  private safeError(value: string) { return value.replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]').slice(0, 500); }
  private slug(name: string, suffix?: string) {
    const base = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 180);
    return suffix ? `${base}-${suffix}` : base;
  }
}
