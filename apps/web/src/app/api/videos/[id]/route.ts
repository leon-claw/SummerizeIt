import { getLibraryStore, guardDemoModeWrite } from '../../../../server/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const video = getLibraryStore().getVideo(id);
  if (!video) {
    return Response.json({ error: '未找到该视频记录' }, { status: 404 });
  }
  return Response.json({ video });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const blocked = guardDemoModeWrite();
  if (blocked) return blocked;

  const { id } = await context.params;
  const deleted = getLibraryStore().deleteVideo(id);
  if (!deleted) {
    return Response.json({ error: '未找到该视频记录' }, { status: 404 });
  }
  return Response.json({ ok: true });
}
