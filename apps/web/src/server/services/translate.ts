import type { TranscriptSegment } from '@summarizeit/shared';
import type { ResolvedLlmConfig } from '../storage';

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

function buildAuthHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}

function formatFetchError(err: unknown, endpoint: string): string {
  if (!(err instanceof Error)) {
    return `${endpoint} 请求失败：${String(err)}`;
  }
  const cause = (err as Error & { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const c = cause as { code?: string; message?: string; errno?: number | string };
    const detail = [c.code, c.message].filter(Boolean).join(' ');
    if (detail) {
      return `${endpoint} 请求失败：${err.message} (${detail})`;
    }
  }
  return `${endpoint} 请求失败：${err.message}`;
}

export async function testLlmConnection(config: {
  baseUrl: string;
  apiKey: string;
  model: string;
}): Promise<{ ok: boolean; message: string }> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const modelName = config.model.trim();
  if (!baseUrl || !modelName) {
    return { ok: false, message: '请填写完整的 Base URL 和模型名称' };
  }

  const headers = buildAuthHeaders(config.apiKey);

  try {
    const modelsRes = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(12_000),
    });

    if (modelsRes.ok) {
      const payload = (await modelsRes.json().catch(() => null)) as {
        data?: Array<{ id?: string }>;
      } | null;
      const modelIds = Array.isArray(payload?.data)
        ? payload.data.map((m) => m.id).filter(Boolean)
        : [];
      if (modelIds.length > 0 && !modelIds.includes(modelName)) {
        return {
          ok: true,
          message: `接口可达，但 /models 未列出 "${modelName}"（可用示例：${modelIds.slice(0, 3).join(', ')}）`,
        };
      }
      return { ok: true, message: `连接正常（模型 ${modelName} 可用）` };
    }

    if (modelsRes.status === 404 || modelsRes.status === 405) {
      const chatRes = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: modelName,
          messages: [{ role: 'user', content: 'hi' }],
          max_tokens: 1,
        }),
        signal: AbortSignal.timeout(15_000),
      });

      if (chatRes.ok) {
        return { ok: true, message: '连接正常' };
      }
      const errText = await chatRes.text().catch(() => '');
      return {
        ok: false,
        message: `POST ${baseUrl}/chat/completions 响应异常 (HTTP ${chatRes.status})${errText ? `\n${errText.slice(0, 400)}` : ''}`,
      };
    }

    const errText = await modelsRes.text().catch(() => '');
    return {
      ok: false,
      message: `GET ${baseUrl}/models 验证失败 (HTTP ${modelsRes.status})${errText ? `\n${errText.slice(0, 400)}` : ''}`,
    };
  } catch (err) {
    return {
      ok: false,
      message: formatFetchError(err, baseUrl),
    };
  }
}

export function extractTranslationJson(rawText: string): Array<{ id: string; zh: string }> {
  // Strip <think>...</think> blocks produced by reasoning models
  const withoutThink = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : withoutThink;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new Error(`模型未返回有效 JSON 译文格式：${candidate.slice(0, 200)}`);
  }
  const parsed = JSON.parse(candidate.slice(start, end + 1)) as {
    translations?: Array<{ id?: string; zh?: string }>;
  };
  if (!Array.isArray(parsed.translations)) {
    throw new Error('模型返回的译文结构缺少 translations 数组');
  }
  return parsed.translations.filter(
    (item): item is { id: string; zh: string } =>
      typeof item.id === 'string' &&
      typeof item.zh === 'string' &&
      item.zh.trim().length > 0,
  );
}

function combineSignals(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([signal, timeoutSignal]);
  }
  return signal;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('翻译已取消'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('翻译已取消'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function requestBatchTranslations(options: {
  items: Array<{ id: string; text: string }>;
  contextPrev: string;
  config: ResolvedLlmConfig;
  signal?: AbortSignal;
  fetchImpl: typeof fetch;
  retryDelayBaseMs: number;
}): Promise<Record<string, string>> {
  const { items, contextPrev, config, signal, fetchImpl, retryDelayBaseMs } = options;
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const headers = buildAuthHeaders(config.apiKey);

  const userPrompt = [
    contextPrev
      ? `Previous context (for reference only, DO NOT output): ${contextPrev}`
      : '',
    `Translate ALL ${items.length} items below into fluent, natural Simplified Chinese. Keep technical terms accurate. You MUST return an entry for EVERY single id (${items.map((i) => i.id).join(', ')}).`,
    'Return ONLY valid JSON: {"translations":[{"id":"...","zh":"..."}]}',
    JSON.stringify({ items }),
  ]
    .filter(Boolean)
    .join('\n\n');

  const maxAttempts = 3;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (signal?.aborted) {
      throw new Error('翻译已取消');
    }

    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        signal: combineSignals(signal, 90_000),
        body: JSON.stringify({
          model: config.model,
          temperature: 0.2,
          messages: [
            {
              role: 'system',
              content:
                'You are a precise bilingual video transcript translator. Translate every provided paragraph into natural Simplified Chinese without skipping or merging any segment ID. Respond with valid JSON only.',
            },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
    } catch (err) {
      if (signal?.aborted) {
        throw new Error('翻译已取消');
      }
      lastError = new Error(formatFetchError(err, `POST ${baseUrl}/chat/completions`));
      if (attempt < maxAttempts) {
        await sleep(retryDelayBaseMs * attempt, signal);
        continue;
      }
      throw lastError;
    }

    if (res.status === 429 || res.status === 503 || res.status === 502 || res.status === 504) {
      const errBody = await res.text().catch(() => '');
      lastError = new Error(
        `翻译服务暂不可用 (HTTP ${res.status} · POST ${baseUrl}/chat/completions)${errBody ? `\n${errBody.slice(0, 400)}` : ''}`,
      );
      if (attempt < maxAttempts) {
        await sleep(retryDelayBaseMs * attempt, signal);
        continue;
      }
      throw lastError;
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `翻译请求失败 (HTTP ${res.status} · POST ${baseUrl}/chat/completions)${errBody ? `\n${errBody.slice(0, 400)}` : ''}`,
      );
    }

    const json = (await res.json()) as {
      choices?: Array<{
        message?: { content?: string | null; reasoning_content?: string | null };
      }>;
    };
    const content = json.choices?.[0]?.message?.content ?? '';
    if (!content.trim()) {
      lastError = new Error('模型返回空内容（可能因推理 token 耗尽，请更换非思考模型或调大上限）');
      if (attempt < maxAttempts) {
        await sleep(retryDelayBaseMs * attempt, signal);
        continue;
      }
      throw lastError;
    }

    const parsedItems = extractTranslationJson(content);
    const out: Record<string, string> = {};
    for (const item of parsedItems) {
      out[item.id] = item.zh.trim();
    }
    return out;
  }

  throw lastError ?? new Error('翻译请求失败');
}

export async function translateSegmentsBatch(options: {
  segments: TranscriptSegment[];
  config: ResolvedLlmConfig;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  retryDelayBaseMs?: number;
  batchSize?: number;
  onBatchComplete?: (
    progressPct: number,
    partialTranslations: Record<string, string>,
    translatedCount: number,
    totalCount: number,
  ) => void;
}): Promise<Record<string, string>> {
  const {
    segments,
    config,
    signal,
    fetchImpl = fetch,
    retryDelayBaseMs = 2500,
    batchSize = 10,
    onBatchComplete,
  } = options;

  const allTranslations: Record<string, string> = {};
  for (const s of segments) {
    if (s.translatedText?.trim()) {
      allTranslations[s.id] = s.translatedText.trim();
    }
  }

  const totalCount = segments.length;
  const pending = segments.filter((s) => !allTranslations[s.id]);

  if (pending.length === 0) {
    onBatchComplete?.(100, allTranslations, totalCount, totalCount);
    return allTranslations;
  }

  const BATCH_SIZE = Math.max(1, batchSize);
  const totalBatches = Math.ceil(pending.length / BATCH_SIZE);

  for (let batchIdx = 0; batchIdx < totalBatches; batchIdx += 1) {
    if (signal?.aborted) {
      throw new Error('翻译已取消');
    }

    const batch = pending.slice(
      batchIdx * BATCH_SIZE,
      (batchIdx + 1) * BATCH_SIZE,
    );
    const firstGlobalIdx = segments.findIndex((s) => s.id === batch[0].id);
    const contextPrev = segments
      .slice(Math.max(0, firstGlobalIdx - 2), firstGlobalIdx)
      .map((s) => s.text)
      .join(' ')
      .slice(-300);

    const payloadItems = batch.map((s) => ({ id: s.id, text: s.text }));
    const batchMap = await requestBatchTranslations({
      items: payloadItems,
      contextPrev,
      config,
      signal,
      fetchImpl,
      retryDelayBaseMs,
    });

    // Missing-ID backfill: if the model skipped a few IDs, run one focused retry for just those missing items
    const missingItems = payloadItems.filter((item) => !batchMap[item.id]);
    if (missingItems.length > 0 && missingItems.length <= 6 && !signal?.aborted) {
      try {
        const backfillMap = await requestBatchTranslations({
          items: missingItems,
          contextPrev,
          config,
          signal,
          fetchImpl,
          retryDelayBaseMs,
        });
        Object.assign(batchMap, backfillMap);
      } catch {
        // Keep whatever succeeded from the batch
      }
    }

    Object.assign(allTranslations, batchMap);
    const translatedCount = Object.keys(allTranslations).length;
    const progressPct = Math.min(
      100,
      Math.round((translatedCount / Math.max(1, totalCount)) * 100),
    );
    onBatchComplete?.(progressPct, batchMap, translatedCount, totalCount);
  }

  return allTranslations;
}
