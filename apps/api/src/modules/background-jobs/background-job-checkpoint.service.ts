import { Injectable } from '@nestjs/common';
import { JobExecutionRepository } from './background-job.repository';
import { ServiceUnavailableException } from '@nestjs/common';
import { withMongoPersistenceRetry } from '../../core/platform/mongodb-persistence-retry';

@Injectable()
export class JobCheckpointService {
  constructor(private readonly executions: JobExecutionRepository) {}
  async update(executionId: string, checkpoint: Record<string, unknown>, progress?: number) {
    try {
      return await withMongoPersistenceRetry(
        { operation: 'background-job.checkpoint', executionId },
        () => this.executions.update(executionId, { checkpoint, ...(progress !== undefined ? { progress } : {}) }),
      );
    } catch (error) {
      throw new ServiceUnavailableException(`DATABASE_PERSISTENCE_FAILED: unable to persist job checkpoint: ${error instanceof Error ? error.message : 'unknown database error'}`);
    }
  }
}
