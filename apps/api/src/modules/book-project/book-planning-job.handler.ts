import { Injectable, OnModuleInit } from '@nestjs/common';
import { JobRegistry } from '../background-jobs/background-job.registry';
import type { JobContext, JobHandler } from '../background-jobs/interfaces/background-job.interface';
import { BookPlanningOrchestrator } from './book-planning-orchestrator.service';

interface BookPlanningPayload extends Record<string, unknown> {
  bookId?: unknown;
  generationRequestId?: unknown;
  resumeCheckpoint?: Record<string, unknown>;
}

@Injectable()
export class BookPlanningJobHandler implements JobHandler<BookPlanningPayload>, OnModuleInit {
  readonly key = 'book.research_blueprint.plan';

  constructor(
    private readonly registry: JobRegistry,
    private readonly orchestrator: BookPlanningOrchestrator,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler(this);
  }

  handle(payload: BookPlanningPayload, context: JobContext): Promise<Record<string, unknown>> {
    if (typeof payload.bookId !== 'string' || typeof payload.generationRequestId !== 'string') {
      throw new Error('Invalid book planning payload');
    }
    return this.orchestrator.run({
      bookId: payload.bookId,
      generationRequestId: payload.generationRequestId,
      executionId: context.executionId,
      checkpointData: payload.resumeCheckpoint ?? context.checkpointData,
      cancellationRequested: () => context.cancellationRequested(),
      checkpoint: (data, progress) => context.checkpoint(data, progress),
    });
  }
}
