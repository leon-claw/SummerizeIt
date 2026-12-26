import { getLibraryStore, guardDemoModeWrite } from '../../../../server/runtime';
import { testProxyConnection } from '../../../../server/services/mediaMetadata';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const blocked = guardDemoModeWrite();
  if (blocked) return blocked;

  const body = (await request.json().catch(() => ({}))) as {
    proxyUrl?: unknown;
  };
  const incoming = typeof body.proxyUrl === 'string' ? body.proxyUrl.trim() : '';
  const resolved = incoming || getLibraryStore().getResolvedProxyUrl().proxyUrl;

  const result = await testProxyConnection(resolved);
  return Response.json(result, { status: result.ok ? 200 : 400 });
}
