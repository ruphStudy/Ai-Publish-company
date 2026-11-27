import { GenerationRequestStatus } from './entities/generation-request.entity';

export function generationRecoveryPresentation(persistedState: string | null | undefined, requestStatus: GenerationRequestStatus | string | undefined) {
  const state = persistedState ?? 'NONE';
  if (['STALE', 'RECOVERING'].includes(state)) return { recoveryState: state, recovering: true, activity: 'Recovering generation' };
  if (state.startsWith('FAILED_')) return { recoveryState: state, recovering: false, activity: null };
  if (requestStatus === GenerationRequestStatus.RETRY_PENDING) return { recoveryState: 'RETRY_PENDING', recovering: false, activity: null };
  if ([GenerationRequestStatus.RUNNING, GenerationRequestStatus.QUEUED].includes(requestStatus as GenerationRequestStatus)) return { recoveryState: 'ACTIVE', recovering: false, activity: null };
  return { recoveryState: 'NONE', recovering: false, activity: null };
}
