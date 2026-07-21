import { Injectable, OnModuleInit } from '@nestjs/common';

import { JobRegistry } from '../background-jobs/background-job.registry';
import type { JobContext, JobHandler } from '../background-jobs/interfaces/background-job.interface';
import { GenerationOrchestrator } from './generation-orchestrator.service';

interface BookGenerationPayload extends Record<string, unknown> {
  projectId?: unknown;
  generationRequestId?: unknown;
  resumeCheckpoint?: Record<string, unknown>;
}

@Injectable()
export class GenerationOrchestratorJobHandler implements JobHandler<BookGenerationPayload>, OnModuleInit {
  readonly key = 'book.generation.orchestrate';

  constructor(
    private readonly registry: JobRegistry,
    private readonly orchestrator: GenerationOrchestrator,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler(this);
  }

  handle(payload: BookGenerationPayload, context: JobContext): Promise<Record<string, unknown>> {
    if (typeof payload.projectId !== 'string' || typeof payload.generationRequestId !== 'string') {
      throw new Error('Invalid book generation payload');
    }

    return this.orchestrator.run({
      projectId: payload.projectId,
      generationRequestId: payload.generationRequestId,
      executionId: context.executionId,
      checkpointData: payload.resumeCheckpoint ?? context.checkpointData,
      cancellationRequested: () => context.cancellationRequested(),
      checkpoint: (data, progress) => context.checkpoint(data, progress),
    });
  }
}
