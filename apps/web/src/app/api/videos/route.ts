import { getLibraryStore } from '../../../server/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const store = getLibraryStore();
  return Response.json({ videos: store.listVideos() });
}
