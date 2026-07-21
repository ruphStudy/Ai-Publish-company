import { Injectable, OnModuleInit } from '@nestjs/common';
import { JobRegistry } from '../background-jobs/background-job.registry';
import type { JobContext, JobHandler } from '../background-jobs/interfaces/background-job.interface';
import { BookFinalizationOrchestrator } from './book-finalization-orchestrator.service';

interface BookFinalizationPayload extends Record<string, unknown> {
  bookId?: unknown;
  generationRequestId?: unknown;
}

@Injectable()
export class BookFinalizationJobHandler implements JobHandler<BookFinalizationPayload>, OnModuleInit {
  readonly key = 'book.finalization.review_ready';

  constructor(
    private readonly registry: JobRegistry,
    private readonly orchestrator: BookFinalizationOrchestrator,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler(this);
  }

  handle(payload: BookFinalizationPayload, context: JobContext): Promise<Record<string, unknown>> {
    if (typeof payload.bookId !== 'string' || typeof payload.generationRequestId !== 'string') throw new Error('Invalid book finalization payload');
    return this.orchestrator.run({
      bookId: payload.bookId,
      generationRequestId: payload.generationRequestId,
      executionId: context.executionId,
      checkpointData: context.checkpointData,
      cancellationRequested: () => context.cancellationRequested(),
      checkpoint: (data, progress) => context.checkpoint(data, progress),
    });
  }
}
