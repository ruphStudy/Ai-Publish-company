import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Job, Queue } from 'bullmq';
import { BACKGROUND_JOBS_QUEUE } from './background-job-dispatcher';
import { JobCancellationService } from './background-job-cancellation.service';
import { JobDispatcher } from './background-job-dispatcher';
import { JobExecutionRepository } from './background-job.repository';
import { JobScheduler } from './background-job-scheduler';
import type { CancelJobDto, TriggerJobDto, UpsertJobScheduleDto } from './dto/background-job.dto';
import { JobExecutionStatus } from './entities/background-job.entity';

@Injectable()
export class BackgroundJobService {
  constructor(@InjectQueue(BACKGROUND_JOBS_QUEUE) private readonly queue: Queue, private readonly dispatcher: JobDispatcher, private readonly executions: JobExecutionRepository, private readonly cancellation: JobCancellationService, private readonly scheduler: JobScheduler) {}
  trigger(dto: TriggerJobDto, userId?: string) { return this.dispatcher.dispatch({ ...dto, payload: dto.payload ?? {}, scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : undefined, createdBy: userId }); }
  async retry(executionId: string, userId?: string) { const execution = await this.executions.findById(executionId); if (!execution) throw new NotFoundException('Job execution not found'); return this.dispatcher.dispatch({ jobKey: execution.jobKey, payload: { ...execution.payload, resumeCheckpoint: execution.checkpoint ?? {} }, tenantId: execution.tenantId ?? undefined, workspaceId: execution.workspaceId ?? undefined, projectId: execution.projectId ?? undefined, providerKey: execution.providerKey ?? undefined, marketplaceKey: execution.marketplaceKey ?? undefined, entityType: execution.entityType ?? undefined, entityId: execution.entityId ?? undefined, parentExecutionId: execution.executionId, correlationId: execution.correlationId ?? undefined, createdBy: userId }); }
  cancel(executionId: string, dto: CancelJobDto, userId?: string) { return this.cancellation.cancel(executionId, dto.reason, userId); }
  pause(executionId: string, userId?: string) { return this.executions.update(executionId, { status: JobExecutionStatus.PAUSED, updatedBy: userId ?? null }); }
  resume(executionId: string, userId?: string) { return this.executions.update(executionId, { status: JobExecutionStatus.QUEUED, updatedBy: userId ?? null }); }
  upsertSchedule(dto: UpsertJobScheduleDto, userId?: string) { return this.scheduler.upsert(dto, userId); }
  enableSchedule(scheduleId: string, enabled: boolean, userId?: string) { return this.scheduler.enable(scheduleId, enabled, userId); }
  triggerDueSchedules() { return this.scheduler.triggerDue(); }

  async waitUntilQueueReady() { await this.queue.waitUntilReady(); }

  async generationJobState(generationRequestId: string, persistedIds: Array<string | null | undefined> = []) {
    const activeExecutions = await this.executions.findActiveMany({ entityId: generationRequestId }, 20);
    const executionIds = [...new Set([...persistedIds.filter((value): value is string => Boolean(value)), ...activeExecutions.map((item) => item.executionId)])];
    for (const executionId of executionIds) {
      const job = await this.queue.getJob(executionId);
      if (!job) continue;
      const state = await this.safeJobState(job);
      if (this.isExecutableState(state)) return { exists: true, executionId, jobId: String(job.id ?? executionId), state };
    }
    return { exists: false, executionId: null, jobId: null, state: 'missing' };
  }

  private safeJobState(job: Job) { return job.getState().catch(() => 'unknown'); }
  private isExecutableState(state: string) { return ['active', 'waiting', 'delayed', 'prioritized', 'waiting-children'].includes(state); }
}
