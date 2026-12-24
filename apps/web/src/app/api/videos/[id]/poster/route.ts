import { readFileSync } from 'node:fs';
import { getLibraryStore } from '../../../../../server/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const posterPath = getLibraryStore().getPosterFilePath(id);
  if (!posterPath) {
    return Response.json({ error: '未找到封面图' }, { status: 404 });
  }

  const buffer = readFileSync(posterPath);
  return new Response(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
