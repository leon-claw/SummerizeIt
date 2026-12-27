import type { SummarizeVideoRequest } from '@summarizeit/shared';
import { startSummarizeJob } from '../../../../../server/handlers';
import {
  getJobManager,
  getLibraryStore,
  guardDemoModeWrite,
} from '../../../../../server/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const blocked = guardDemoModeWrite();
  if (blocked) return blocked;

  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as SummarizeVideoRequest & {
    action?: 'restore-native-chapters';
  };

  const store = getLibraryStore();
  if (body.action === 'restore-native-chapters') {
    const restored = store.restoreNativeChapters(id);
    if (!restored) {
      return Response.json(
        { error: '当前视频没有可恢复的原生章节' },
        { status: 400 },
      );
    }
    return Response.json({ video: restored });
  }

  return startSummarizeJob({
    videoId: id,
    force: Boolean(body.force),
    regenerateChapters: Boolean(body.regenerateChapters),
    store,
    jobManager: getJobManager(),
  });
}
