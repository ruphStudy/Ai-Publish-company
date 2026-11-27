import { Inject, Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectConnection } from '@nestjs/mongoose';
import type { FilterQuery, Connection } from 'mongoose';
import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../../infrastructure/cache/cache.module';
import { BACKGROUND_JOBS_QUEUE } from './background-job-dispatcher';
import type { JobExecution, JobSchedule } from './entities/background-job.entity';
import type { JobExecutionQueryDto, ScheduleQueryDto } from './dto/background-job.dto';
import { JobExecutionRepository, JobScheduleRepository } from './background-job.repository';
import { JobRegistry } from './background-job.registry';

@Injectable()
export class JobQueryService {
  constructor(private readonly registry: JobRegistry, private readonly executions: JobExecutionRepository, private readonly schedules: JobScheduleRepository, @InjectConnection() private readonly connection: Connection, @Inject(REDIS_CLIENT) private readonly redis: Redis, @InjectQueue(BACKGROUND_JOBS_QUEUE) private readonly queue: Queue) {}
  definitions() { return this.registry.all(); }
  executionsList(query: JobExecutionQueryDto) { const filter: FilterQuery<JobExecution> = {}; if (query.jobKey) filter.jobKey = query.jobKey; if (query.queue) filter.queue = query.queue; if (query.status) filter.status = query.status; if (query.tenantId) filter.tenantId = query.tenantId; if (query.workspaceId) filter.workspaceId = query.workspaceId; if (query.deadLetter !== undefined) filter.deadLetter = query.deadLetter; return this.executions.paginate(filter, query.page, query.limit); }
  execution(id: string) { return this.executions.findById(id); }
  schedulesList(query: ScheduleQueryDto) { const filter: FilterQuery<JobSchedule> = {}; if (query.jobKey) filter.jobKey = query.jobKey; if (query.status) filter.status = query.status; if (query.workspaceId) filter.workspaceId = query.workspaceId; return this.schedules.paginate(filter, query.page, query.limit); }
  health() { return { queue: 'background-jobs', status: 'healthy', workers: [{ status: 'ready' }], scheduler: { status: 'ready' } }; }
  async generationDiagnostics() {
    const checkId = `diagnostic-${Date.now()}`;
    const db = this.connection.db;
    if (!db) throw new Error('MongoDB connection is unavailable');
    const collection = db.collection('generation_diagnostics');
    const mongoPingResult = await db.admin().ping();
    await collection.insertOne({ checkId, createdAt: new Date() });
    const mongoReadWrite = Boolean(await collection.findOne({ checkId }));
    await collection.deleteOne({ checkId });
    const [redis, counts, workers, recovery] = await Promise.all([
      this.redis.ping(),
      this.queue.getJobCounts('waiting', 'active', 'delayed', 'failed'),
      this.queue.getWorkers().catch(() => []),
      db.collection('generation_requests').aggregate([{ $match: { status: { $in: ['QUEUED', 'RUNNING', 'RETRY_PENDING'] } } }, { $group: { _id: '$status', count: { $sum: 1 } } }]).toArray(),
    ]);
    const openAi = await this.openAiConnectivity();
    return { status: mongoPingResult.ok === 1 && mongoReadWrite && redis === 'PONG' && openAi.status !== 'failed' ? 'ok' : 'degraded', mongodb: { ping: mongoPingResult.ok === 1, readWrite: mongoReadWrite }, redis: { ping: redis }, queue: { name: BACKGROUND_JOBS_QUEUE, counts, workerCount: workers.length }, openAi, recovery: { activeRequests: recovery.map((item) => ({ status: item._id, count: item.count })) }, checkedAt: new Date().toISOString() };
  }

  private async openAiConnectivity() {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return { status: 'not_configured' };
    const baseUrl = process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1';
    const model = process.env.OPENAI_MODEL_DEFAULT ?? process.env.OPENAI_WRITING_MODEL ?? 'gpt-5';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(`${baseUrl}/models/${encodeURIComponent(model)}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: controller.signal });
      return { status: response.ok ? 'reachable' : response.status >= 500 || response.status === 429 ? 'transient_failure' : 'failed', httpStatus: response.status, requestId: response.headers.get('x-request-id') ?? undefined };
    } catch (error) {
      return { status: 'transient_failure', error: error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'network_error' };
    } finally {
      clearTimeout(timer);
    }
  }
}
