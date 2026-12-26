import {
  getJobManager,
  getLibraryStore,
  guardDemoModeWrite,
} from '../../../../../server/runtime';
import { startModelDownloadJob } from '../../../../../server/services/modelDownloader';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const blocked = guardDemoModeWrite();
  if (blocked) return blocked;

  const body = (await request.json().catch(() => ({}))) as {
    modelId?: unknown;
    useMirror?: unknown;
  };
  const modelId = typeof body.modelId === 'string' ? body.modelId.trim() : '';
  const useMirror = body.useMirror === true;

  return startModelDownloadJob({
    modelId,
    useMirror,
    store: getLibraryStore(),
    jobManager: getJobManager(),
  });
}
