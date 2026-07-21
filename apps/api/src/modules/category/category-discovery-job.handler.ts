import { Injectable, OnModuleInit } from '@nestjs/common';
import type { JobContext, JobHandler, JobPayload } from '../background-jobs/interfaces/background-job.interface';
import { JobRegistry } from '../background-jobs/background-job.registry';
import { CATEGORY_DISCOVERY_JOB_KEY, CategoryDiscoveryService } from './category-discovery.service';

@Injectable()
export class CategoryDiscoveryJobHandler implements JobHandler, OnModuleInit {
  readonly key = CATEGORY_DISCOVERY_JOB_KEY;

  constructor(
    private readonly registry: JobRegistry,
    private readonly discovery: CategoryDiscoveryService,
  ) {}

  onModuleInit() {
    this.registry.registerHandler(this);
  }

  async handle(payload: JobPayload, context: JobContext) {
    await context.checkpoint({ status: 'starting' }, 5);
    const result = await this.discovery.refresh({
      market: typeof payload.market === 'string' ? payload.market : 'US',
      language: typeof payload.language === 'string' ? payload.language : 'en',
      executionId: context.executionId,
      checkpoint: typeof payload.resumeCheckpoint === 'object' && payload.resumeCheckpoint ? payload.resumeCheckpoint as Record<string, unknown> : context.checkpointData,
      onCheckpoint: (checkpoint, progress) => context.checkpoint(checkpoint, progress),
    });
    await context.checkpoint({ status: 'completed', ...result }, 100);
    return result;
  }
}
