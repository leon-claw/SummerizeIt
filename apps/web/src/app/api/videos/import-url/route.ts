import { startUrlImportJob } from '../../../../server/handlers';
import { getJobManager, getLibraryStore } from '../../../../server/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    url?: unknown;
    forceReextract?: unknown;
  };
  const url = typeof body.url === 'string' ? body.url : '';
  const forceReextract = body.forceReextract === true;
  return startUrlImportJob({
    url,
    forceReextract,
    store: getLibraryStore(),
    jobManager: getJobManager(),
  });
}
