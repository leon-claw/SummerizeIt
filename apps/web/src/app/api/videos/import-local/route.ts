import { startLocalImportJob } from '../../../../server/handlers';
import {
  getJobManager,
  getLibraryStore,
  guardDemoModeWrite,
} from '../../../../server/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const blocked = guardDemoModeWrite();
  if (blocked) return blocked;

  const form = await request.formData();
  const videoEntry = form.get('video');
  const subtitleEntry = form.get('subtitle');

  if (!(videoEntry instanceof File) || videoEntry.size === 0) {
    return Response.json(
      { error: '请先选择要导入的本地视频文件' },
      { status: 400 },
    );
  }

  const subtitleFile =
    subtitleEntry instanceof File && subtitleEntry.size > 0
      ? subtitleEntry
      : null;

  return startLocalImportJob({
    videoFile: videoEntry,
    subtitleFile,
    store: getLibraryStore(),
    jobManager: getJobManager(),
  });
}
