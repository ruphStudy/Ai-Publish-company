import { Injectable, OnModuleInit } from '@nestjs/common';
import { JobRegistry } from '../background-jobs/background-job.registry';
import type { JobContext, JobHandler } from '../background-jobs/interfaces/background-job.interface';
import { BookWritingOrchestrator } from './book-writing-orchestrator.service';

interface BookWritingPayload extends Record<string, unknown> {
  bookId?: unknown;
  generationRequestId?: unknown;
}

@Injectable()
export class BookWritingJobHandler implements JobHandler<BookWritingPayload>, OnModuleInit {
  readonly key = 'book.chapter_generation.write';

  constructor(
    private readonly registry: JobRegistry,
    private readonly orchestrator: BookWritingOrchestrator,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler(this);
  }

  handle(payload: BookWritingPayload, context: JobContext): Promise<Record<string, unknown>> {
    if (typeof payload.bookId !== 'string' || typeof payload.generationRequestId !== 'string') throw new Error('Invalid book writing payload');
    return this.orchestrator.run({
      bookId: payload.bookId,
      generationRequestId: payload.generationRequestId,
      executionId: context.executionId,
      cancellationRequested: () => context.cancellationRequested(),
      checkpoint: (data, progress) => context.checkpoint(data, progress),
    });
  }
}
