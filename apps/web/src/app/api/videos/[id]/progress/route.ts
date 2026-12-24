import { getLibraryStore } from '../../../../../server/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    lastPositionSec?: number;
  };
  const positionSec = Number(body.lastPositionSec);
  if (!Number.isFinite(positionSec) || positionSec < 0) {
    return Response.json({ error: '无效的播放进度' }, { status: 400 });
  }

  const updated = getLibraryStore().updateProgress(id, positionSec);
  if (!updated) {
    return Response.json({ error: '未找到该视频记录' }, { status: 404 });
  }
  return Response.json({ video: updated });
}
