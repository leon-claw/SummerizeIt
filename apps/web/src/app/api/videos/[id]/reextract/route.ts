import { startUrlImportJob } from '../../../../../server/handlers';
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
  const store = getLibraryStore();
  const video = store.getVideo(id);
  if (!video) {
    return Response.json({ error: '未找到该视频记录' }, { status: 404 });
  }
  if (!video.sourceUrl) {
    return Response.json(
      { error: '仅在线视频支持重新提取，本地视频请重新导入' },
      { status: 400 },
    );
  }

  return startUrlImportJob({
    url: video.sourceUrl,
    forceReextract: true,
    replaceVideoId: id,
    store,
    jobManager: getJobManager(),
  });
}
