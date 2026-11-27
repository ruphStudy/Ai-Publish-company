import type { Job } from 'bullmq';

jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => undefined,
  Processor: () => (target: unknown) => target,
  WorkerHost: class WorkerHost {},
}));

jest.mock('../../core/platform/mongodb-persistence-retry', () => {
  const actual = jest.requireActual('../../core/platform/mongodb-persistence-retry');
  return {
    ...actual,
    withMongoPersistenceRetry: async (_context: unknown, operation: () => Promise<unknown>) => {
      let lastError: unknown;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          return await operation();
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError;
    },
  };
});

import { BackgroundJobWorker } from './background-job.worker';
import { JobExecutionStatus } from './entities/background-job.entity';

describe('BackgroundJobWorker failure persistence', () => {
  const execution = {
    executionId: 'execution-1',
    jobKey: 'book.research_blueprint.plan',
    payload: {},
    tenantId: null,
    workspaceId: null,
    projectId: 'project-1',
    providerKey: 'openai',
    marketplaceKey: null,
    correlationId: 'correlation-1',
    checkpoint: {},
    startedAt: null,
    attemptCount: 0,
  };
  const definition = {
    handlerKey: 'planning-handler',
    timeoutMs: 60_000,
    retryPolicy: { attempts: 3 },
  };

  function createWorker(handler: { handle: jest.Mock }, update: jest.Mock) {
    const registry = {
      find: jest.fn().mockReturnValue(definition),
      handler: jest.fn().mockReturnValue(handler),
    };
    const executions = {
      findById: jest.fn().mockResolvedValue(execution),
      update,
    };
    const checkpoints = { update: jest.fn().mockResolvedValue(undefined) };
    const cancellation = { requested: jest.fn().mockResolvedValue(false) };
    return new BackgroundJobWorker(registry as never, executions as never, checkpoints as never, cancellation as never);
  }

  it('preserves the original handler error when failure persistence remains unavailable', async () => {
    const originalError = new Error('planning stage failed');
    const persistenceError = Object.assign(new Error('connection pool cleared'), { name: 'PoolClearedOnNetworkError' });
    const update = jest
      .fn()
      .mockResolvedValueOnce({ ...execution, status: JobExecutionStatus.RUNNING })
      .mockRejectedValue(persistenceError);
    const worker = createWorker({ handle: jest.fn().mockRejectedValue(originalError) }, update);

    await expect(worker.process({ data: { executionId: execution.executionId } } as Job<{ executionId: string }>)).rejects.toBe(originalError);
    expect(update).toHaveBeenCalledTimes(4);
  });

  it('leaves successful execution persistence unchanged', async () => {
    const result = { status: 'ok' };
    const update = jest.fn().mockResolvedValue({});
    const worker = createWorker({ handle: jest.fn().mockResolvedValue(result) }, update);

    await expect(worker.process({ data: { executionId: execution.executionId } } as Job<{ executionId: string }>)).resolves.toBeUndefined();

    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenNthCalledWith(1, execution.executionId, expect.objectContaining({ status: JobExecutionStatus.RUNNING }));
    expect(update).toHaveBeenNthCalledWith(2, execution.executionId, expect.objectContaining({ status: JobExecutionStatus.SUCCEEDED, resultSummary: result }));
  });
});
