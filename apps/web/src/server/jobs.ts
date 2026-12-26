import { randomUUID } from 'node:crypto';
import type { JobErrorCode, JobKind, JobSnapshot } from '@summarizeit/shared';

interface InternalJob {
  snapshot: JobSnapshot;
  controller: AbortController;
}

export class JobManager {
  private readonly jobs = new Map<string, InternalJob>();

  createJob(kind: JobKind, targetLabel: string, initialStageLabel: string): {
    job: JobSnapshot;
    signal: AbortSignal;
  } {
    const id = `job-${randomUUID().slice(0, 12)}`;
    const controller = new AbortController();
    const snapshot: JobSnapshot = {
      id,
      kind,
      status: 'running',
      stageIndex: 0,
      stageLabel: initialStageLabel,
      progress: 5,
      targetLabel,
    };
    this.jobs.set(id, { snapshot, controller });
    return { job: { ...snapshot }, signal: controller.signal };
  }

  updateJob(
    id: string,
    patch: Partial<
      Pick<
        JobSnapshot,
        | 'stageIndex'
        | 'stageLabel'
        | 'progress'
        | 'videoId'
        | 'translatedCount'
        | 'totalCount'
        | 'downloadedMb'
        | 'totalMb'
      >
    >,
  ): JobSnapshot | null {
    const entry = this.jobs.get(id);
    if (!entry || entry.snapshot.status === 'cancelled') return null;
    entry.snapshot = {
      ...entry.snapshot,
      ...patch,
    };
    return { ...entry.snapshot };
  }

  completeJob(
    id: string,
    videoId?: string,
    opts?: { alreadyExists?: boolean },
  ): JobSnapshot | null {
    const entry = this.jobs.get(id);
    if (!entry || entry.snapshot.status === 'cancelled') return null;
    entry.snapshot = {
      ...entry.snapshot,
      status: 'completed',
      progress: 100,
      stageIndex: 2,
      videoId: videoId ?? entry.snapshot.videoId,
      ...(opts?.alreadyExists ? { alreadyExists: true } : {}),
    };
    return { ...entry.snapshot };
  }

  failJob(
    id: string,
    errorMessage: string,
    errorCode?: JobErrorCode,
  ): JobSnapshot | null {
    const entry = this.jobs.get(id);
    if (!entry || entry.snapshot.status === 'cancelled') return null;
    entry.snapshot = {
      ...entry.snapshot,
      status: 'failed',
      error: errorMessage,
      ...(errorCode ? { errorCode } : {}),
    };
    return { ...entry.snapshot };
  }

  cancelJob(id: string): JobSnapshot | null {
    const entry = this.jobs.get(id);
    if (!entry) return null;
    if (entry.snapshot.status === 'running' || entry.snapshot.status === 'queued') {
      entry.snapshot = {
        ...entry.snapshot,
        status: 'cancelled',
        error: '已取消',
      };
      entry.controller.abort();
    }
    return { ...entry.snapshot };
  }

  getJob(id: string): JobSnapshot | null {
    const entry = this.jobs.get(id);
    return entry ? { ...entry.snapshot } : null;
  }

  isCancelled(id: string): boolean {
    return this.jobs.get(id)?.snapshot.status === 'cancelled';
  }
}
