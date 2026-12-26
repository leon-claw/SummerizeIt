import { startTranslateJob } from '../../../../../server/handlers';
import {
  getJobManager,
  getLibraryStore,
  guardDemoModeWrite,
} from '../../../../../server/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const blocked = guardDemoModeWrite();
  if (blocked) return blocked;

  const { id } = await context.params;
  return startTranslateJob({
    videoId: id,
    store: getLibraryStore(),
    jobManager: getJobManager(),
  });
}
