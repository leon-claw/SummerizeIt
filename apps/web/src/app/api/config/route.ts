import type { LlmConfigInput } from '@summarizeit/shared';
import { getLibraryStore, guardDemoModeWrite } from '../../../server/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function validateProxyUrl(raw: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(parsed.protocol)) {
      return `代理协议不支持（当前为 ${parsed.protocol}），请使用 http://、https:// 或 socks5://`;
    }
    return null;
  } catch {
    return `代理地址格式无效：${raw}（示例：http://127.0.0.1:7890）`;
  }
}

export async function GET() {
  return Response.json({ config: getLibraryStore().getPublicLlmConfig() });
}

export async function PUT(request: Request) {
  const blocked = guardDemoModeWrite();
  if (blocked) return blocked;

  const body = (await request.json().catch(() => ({}))) as Partial<LlmConfigInput>;
  const baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim() : undefined;
  const model = typeof body.model === 'string' ? body.model.trim() : undefined;
  const proxyUrl = typeof body.proxyUrl === 'string' ? body.proxyUrl.trim() : undefined;
  const asrModelPath =
    typeof body.asrModelPath === 'string' ? body.asrModelPath.trim() : undefined;
  const preset = body.preset;
  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : undefined;

  if (proxyUrl !== undefined) {
    const proxyErr = validateProxyUrl(proxyUrl);
    if (proxyErr) {
      return Response.json({ error: proxyErr }, { status: 400 });
    }
  }

  // Only require both baseUrl and model if user provided one of them
  const hasPartialLlm =
    (baseUrl !== undefined && Boolean(baseUrl) !== Boolean(model)) ||
    (model !== undefined && Boolean(baseUrl) !== Boolean(model));
  if (hasPartialLlm) {
    return Response.json(
      { error: '配置大模型时请同时填写 Base URL 和模型名称（若仅配置代理，可将这两项留空）' },
      { status: 400 },
    );
  }

  const updated = getLibraryStore().saveLlmConfig({
    preset,
    baseUrl,
    apiKey,
    model,
    proxyUrl,
    asrModelPath,
  });
  return Response.json({ config: updated });
}

export async function DELETE() {
  const blocked = guardDemoModeWrite();
  if (blocked) return blocked;

  return Response.json({ config: getLibraryStore().clearLlmConfig() });
}
