import { Types } from 'mongoose';

jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

import { BookGenerationRecoveryService } from './book-generation-recovery.service';
import { BookProjectStatus } from './entities/book-project.entity';
import { GenerationRequestStage, GenerationRequestStatus } from './entities/generation-request.entity';
import { generationRecoveryPresentation } from './generation-recovery-status';

const staleDate = new Date(Date.now() - 600_000);

function request(overrides: Record<string, unknown> = {}) {
  return {
    _id: new Types.ObjectId(), projectId: new Types.ObjectId(), status: GenerationRequestStatus.RUNNING,
    currentStage: GenerationRequestStage.KNOWLEDGE_SYNTHESIS, progress: 20, heartbeatAt: staleDate,
    lastActivityAt: staleDate, updatedAt: staleDate, activeJobId: 'old-execution', activeExecutionId: 'old-execution',
    recoveryState: 'NONE', recoveryAttemptCount: 0, bookSetup: { language: 'en' }, categoryHierarchy: [{ id: 'category-1' }],
    isTestLimited: false, maxChaptersLimit: null, ...overrides,
  };
}

function setup(options: { candidates?: Array<Record<string, unknown>>; queueStates?: Array<Record<string, unknown>>; durableStage?: Record<string, unknown> | null; acceptedChapters?: number; claimModified?: number } = {}) {
  const candidates = options.candidates ?? [request()];
  const findExec = jest.fn().mockResolvedValue(candidates);
  const requests = {
    find: jest.fn(() => ({ sort: () => ({ limit: () => ({ exec: findExec }) }) })),
    updateOne: jest.fn(() => ({ exec: jest.fn().mockResolvedValue({ modifiedCount: options.claimModified ?? 1 }) })),
  };
  const stages = {
    findOne: jest.fn(() => ({ sort: () => ({ lean: jest.fn().mockResolvedValue(options.durableStage === undefined ? { stage: GenerationRequestStage.RESEARCH, completedAt: staleDate, outputReferenceId: 'research-1' } : options.durableStage) }) })),
    updateMany: jest.fn(() => ({ exec: jest.fn().mockResolvedValue({ modifiedCount: 1 }) })),
  };
  const chapters = { countDocuments: jest.fn(() => ({ exec: jest.fn().mockResolvedValue(options.acceptedChapters ?? 0) })) };
  const books = { updateOne: jest.fn(() => ({ exec: jest.fn().mockResolvedValue({ modifiedCount: 1 }) })) };
  const queueStates = options.queueStates ?? [{ exists: false, executionId: null, jobId: null, state: 'missing' }];
  const backgroundJobs = {
    waitUntilQueueReady: jest.fn().mockResolvedValue(undefined),
    generationJobState: jest.fn(),
    trigger: jest.fn().mockResolvedValue({ executionId: 'resume-execution' }),
  };
  for (const state of queueStates) backgroundJobs.generationJobState.mockResolvedValueOnce(state);
  const lockUpdate = jest.fn().mockResolvedValue({ modifiedCount: 1, upsertedCount: 0 });
  const connection = {
    asPromise: jest.fn().mockResolvedValue(undefined),
    db: { admin: () => ({ ping: jest.fn().mockResolvedValue({ ok: 1 }) }), collection: () => ({ updateOne: lockUpdate }) },
  };
  const service = new BookGenerationRecoveryService(connection as never, requests as never, books as never, stages as never, chapters as never, backgroundJobs as never);
  return { service, requests, books, stages, chapters, backgroundJobs, findExec };
}

describe('BookGenerationRecoveryService', () => {
  it('enqueues exactly one resume job for stale generating state with no BullMQ job', async () => {
    const context = setup();
    await context.service.runRecoveryScan('TEST');
    expect(context.backgroundJobs.trigger).toHaveBeenCalledTimes(1);
    expect(context.backgroundJobs.trigger).toHaveBeenCalledWith(expect.objectContaining({ jobKey: 'book.research_blueprint.plan', idempotencyKey: expect.stringContaining('book-generation-zombie-recovery:') }));
  });

  it.each(['active', 'waiting', 'delayed'])('does not duplicate an existing %s BullMQ job', async (state) => {
    const context = setup({ queueStates: [{ exists: true, executionId: 'existing', jobId: 'existing', state }] });
    await context.service.runRecoveryScan('TEST');
    expect(context.backgroundJobs.trigger).not.toHaveBeenCalled();
    expect(context.requests.updateOne).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ $set: expect.objectContaining({ activeExecutionId: 'existing', recoveryState: 'ACTIVE' }) }));
  });

  it('does not recover a fresh startup request prematurely', async () => {
    const context = setup({ candidates: [] });
    await context.service.runRecoveryScan('STARTUP');
    expect(context.backgroundJobs.generationJobState).not.toHaveBeenCalled();
    expect(context.backgroundJobs.trigger).not.toHaveBeenCalled();
  });

  it('keeps two scans idempotent when the first resume job is already waiting', async () => {
    const candidate = request();
    const context = setup({ candidates: [candidate], queueStates: [{ exists: false, executionId: null, jobId: null, state: 'missing' }, { exists: true, executionId: 'resume-execution', jobId: 'resume-execution', state: 'waiting' }] });
    await context.service.runRecoveryScan('TEST_ONE');
    await context.service.runRecoveryScan('TEST_TWO');
    expect(context.backgroundJobs.trigger).toHaveBeenCalledTimes(1);
  });

  it('resumes writing from the durable chapter checkpoint and leaves completed stages intact', async () => {
    const candidate = request({ currentStage: GenerationRequestStage.WRITING, progress: 70 });
    const context = setup({ candidates: [candidate], acceptedChapters: 1 });
    await context.service.runRecoveryScan('RESTART');
    expect(context.backgroundJobs.trigger).toHaveBeenCalledWith(expect.objectContaining({
      jobKey: 'book.chapter_generation.write',
      payload: expect.objectContaining({ resumeCheckpoint: expect.objectContaining({ stage: GenerationRequestStage.WRITING, acceptedChapters: 1 }) }),
    }));
    expect(context.stages.updateMany).toHaveBeenCalledWith(expect.objectContaining({ status: 'RUNNING' }), expect.any(Object));
  });

  it('preserves the one-chapter test limit snapshot during recovery', async () => {
    const candidate = request({ currentStage: GenerationRequestStage.WRITING, isTestLimited: true, maxChaptersLimit: 1, totalChapters: 1, plannedTotalChapters: 8 });
    const context = setup({ candidates: [candidate], acceptedChapters: 0, durableStage: { stage: GenerationRequestStage.CHAPTER_PLANNING, completedAt: staleDate, outputReferenceId: 'plans-1' } });
    await context.service.runRecoveryScan('TEST_LIMIT');
    const updates = (context.requests.updateOne.mock.calls as unknown as Array<[unknown, { $set?: Record<string, unknown> }]>).map((call) => call[1]?.$set ?? {});
    expect(updates.every((update) => !('maxChaptersLimit' in update) && !('isTestLimited' in update) && !('plannedTotalChapters' in update))).toBe(true);
    expect(context.backgroundJobs.trigger).toHaveBeenCalledWith(expect.objectContaining({ jobKey: 'book.chapter_generation.write' }));
  });

  it('marks an unsafe zombie non-recoverable instead of leaving it generating', async () => {
    const candidate = request({ currentStage: GenerationRequestStage.KNOWLEDGE_SYNTHESIS, bookSetup: {}, categoryHierarchy: [] });
    const context = setup({ candidates: [candidate], durableStage: null, acceptedChapters: 0 });
    await context.service.runRecoveryScan('UNSAFE');
    expect(context.backgroundJobs.trigger).not.toHaveBeenCalled();
    expect(context.requests.updateOne).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ $set: expect.objectContaining({ status: GenerationRequestStatus.FAILED_NON_RECOVERABLE, recoveryState: 'FAILED_NON_RECOVERABLE' }) }));
    expect(context.books.updateOne).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ $set: { status: BookProjectStatus.GENERATION_FAILED } }));
  });

  it('exposes recovering state and activity through the generation-status mapping', () => {
    expect(generationRecoveryPresentation('RECOVERING', GenerationRequestStatus.QUEUED)).toEqual({ recoveryState: 'RECOVERING', recovering: true, activity: 'Recovering generation' });
    expect(generationRecoveryPresentation('STALE', GenerationRequestStatus.RUNNING)).toEqual({ recoveryState: 'STALE', recovering: true, activity: 'Recovering generation' });
  });
});
