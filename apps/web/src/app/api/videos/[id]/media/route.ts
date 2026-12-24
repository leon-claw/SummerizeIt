import { buildMediaRangeResponse } from '../../../../../server/handlers';
import { getLibraryStore } from '../../../../../server/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const filePath = getLibraryStore().getMediaFilePath(id);
  if (!filePath) {
    return Response.json({ error: '未找到本地媒体文件' }, { status: 404 });
  }
  return buildMediaRangeResponse(filePath, request.headers.get('range'));
}
