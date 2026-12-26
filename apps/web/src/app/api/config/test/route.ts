import type { LlmConfigInput } from '@summarizeit/shared';
import { getLibraryStore, guardDemoModeWrite } from '../../../../server/runtime';
import { testLlmConnection } from '../../../../server/services/translate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const blocked = guardDemoModeWrite();
  if (blocked) return blocked;

  const body = (await request.json().catch(() => ({}))) as Partial<LlmConfigInput>;
  const stored = getLibraryStore().getResolvedLlmConfig();

  const baseUrl =
    typeof body.baseUrl === 'string' && body.baseUrl.trim()
      ? body.baseUrl.trim()
      : stored?.baseUrl ?? '';
  const model =
    typeof body.model === 'string' && body.model.trim()
      ? body.model.trim()
      : stored?.model ?? '';
  const incomingKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const apiKey =
    incomingKey && !incomingKey.includes('••••')
      ? incomingKey
      : stored?.apiKey ?? '';

  const result = await testLlmConnection({ baseUrl, apiKey, model });
  return Response.json(result, { status: result.ok ? 200 : 400 });
}
