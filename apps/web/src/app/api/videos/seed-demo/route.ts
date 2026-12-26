import { getLibraryStore, guardDemoModeWrite } from '../../../../server/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  const blocked = guardDemoModeWrite();
  if (blocked) return blocked;

  const videos = getLibraryStore().seedDemoVideos();
  return Response.json({ videos });
}
