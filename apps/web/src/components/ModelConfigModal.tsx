'use client';

import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LlmConfigInput, LlmConfigPublic, LlmPreset } from '@summarizeit/shared';
import { testLlmConfig, testProxyConfig } from '../api/client';

interface ModelConfigModalProps {
  open: boolean;
  config: LlmConfigPublic | null;
  promptReason?: string | null;
  onClose: () => void;
  onSave: (input: LlmConfigInput) => Promise<void>;
  onClear: () => Promise<void>;
}

const PRESETS: Record<
  Exclude<LlmPreset, 'custom'>,
  { label: string; baseUrl: string; model: string; requiresKey: boolean }
> = {
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    requiresKey: true,
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    requiresKey: true,
  },
  openrouter: {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
    requiresKey: true,
  },
  ollama: {
    label: 'Ollama 本地',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    requiresKey: false,
  },
};

export function ModelConfigModal({
  open,
  config,
  promptReason,
  onClose,
  onSave,
  onClear,
}: ModelConfigModalProps) {
  const [proxyUrl, setProxyUrl] = useState(config?.proxyUrl ?? '');
  const [proxyTestStatus, setProxyTestStatus] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');
  const [proxyTestMessage, setProxyTestMessage] = useState('');
  const [asrModelPath, setAsrModelPath] = useState(
    config?.asrModelPath || config?.asrStatus?.modelPath || '',
  );

  const [preset, setPreset] = useState<LlmPreset>(config?.preset ?? 'deepseek');
  const [baseUrl, setBaseUrl] = useState(config?.baseUrl ?? '');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(config?.model ?? '');
  const [showKey, setShowKey] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [testStatus, setTestStatus] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');
  const [testMessage, setTestMessage] = useState('');

  useEffect(() => {
    if (!open) return;
    setProxyUrl(config?.proxyUrl ?? '');
    setProxyTestStatus('idle');
    setProxyTestMessage('');
    setAsrModelPath(config?.asrModelPath || config?.asrStatus?.modelPath || '');
    setPreset(config?.preset ?? 'deepseek');
    setBaseUrl(config?.baseUrl ?? '');
    setApiKey('');
    setModel(config?.model ?? '');
    setShowKey(false);
    setTestStatus('idle');
    setTestMessage('');
  }, [open, config]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const requiresKey = preset !== 'ollama';
  const hasUsableKey = Boolean(apiKey.trim()) || Boolean(config?.hasApiKey);

  const handleSelectPreset = (nextPreset: Exclude<LlmPreset, 'custom'>) => {
    setPreset(nextPreset);
    setBaseUrl(PRESETS[nextPreset].baseUrl);
    setModel(PRESETS[nextPreset].model);
    setTestStatus('idle');
    setTestMessage('');
  };

  const handleTestProxy = async () => {
    const trimmed = proxyUrl.trim();
    if (!trimmed) {
      setProxyTestStatus('fail');
      setProxyTestMessage('请先填写代理地址（例如 http://127.0.0.1:7890）');
      return;
    }
    setProxyTestStatus('testing');
    setProxyTestMessage('');
    try {
      const result = await testProxyConfig(trimmed);
      setProxyTestStatus(result.ok ? 'ok' : 'fail');
      setProxyTestMessage(result.message);
    } catch (err) {
      setProxyTestStatus('fail');
      setProxyTestMessage(err instanceof Error ? err.message : '代理测试失败');
    }
  };

  const handleTestConnection = async () => {
    if (!baseUrl.trim() || !model.trim() || (requiresKey && !hasUsableKey)) {
      setTestStatus('fail');
      setTestMessage('请填写完整的 Base URL、模型名称与 API Key');
      return;
    }

    setTestStatus('testing');
    setTestMessage('');
    try {
      const result = await testLlmConfig({
        preset,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        model: model.trim(),
      });
      setTestStatus(result.ok ? 'ok' : 'fail');
      setTestMessage(result.message);
    } catch (err) {
      setTestStatus('fail');
      setTestMessage(err instanceof Error ? err.message : '测试失败');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedBase = baseUrl.trim();
    const trimmedModel = model.trim();
    const trimmedProxy = proxyUrl.trim();

    if (Boolean(trimmedBase) !== Boolean(trimmedModel)) {
      setTestStatus('fail');
      setTestMessage(
        '配置大模型时请同时填写 Base URL 和模型名称（仅配置代理时请将两者留空）',
      );
      return;
    }

    if (promptReason && (!trimmedBase || !trimmedModel || (requiresKey && !hasUsableKey))) {
      setTestStatus('fail');
      setTestMessage('请填写完整的 Base URL、模型名称与 API Key');
      return;
    }

    setIsSaving(true);
    setTestStatus('idle');
    setTestMessage('');
    try {
      await onSave({
        preset,
        baseUrl: trimmedBase,
        apiKey: apiKey.trim(),
        model: trimmedModel,
        proxyUrl: trimmedProxy,
        asrModelPath: asrModelPath.trim(),
      });
    } catch (err) {
      setTestStatus('fail');
      setTestMessage(err instanceof Error ? err.message : '保存配置失败');
    } finally {
      setIsSaving(false);
    }
  };

  const keyPlaceholder =
    preset === 'ollama'
      ? '本地模型可留空'
      : config?.hasApiKey
        ? `已保存 (${config.apiKeyMasked})，留空则保持不变`
        : 'sk-...';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1D1A]/25 px-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-[490px] overflow-y-auto rounded-lg border border-[#E6E0D5] bg-[#FFFFFF] shadow-[0_16px_48px_rgba(31,29,26,0.14)]"
      >
        <div className="flex items-center justify-between border-b border-[#E6E0D5] px-5 py-3.5">
          <h2
            id="settings-modal-title"
            className="font-editorial text-[18px] font-medium text-[#1F1D1A]"
          >
            设置
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="rounded p-1 text-[#968E82] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 px-5 py-4">
          {promptReason && (
            <div className="rounded-md border border-[#E6D9C5] bg-[#FBF6EC] px-3.5 py-2.5 text-[12.5px] text-[#7A4B24]">
              {promptReason}
            </div>
          )}

          {/* Network Proxy Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="proxy-url" className="text-[12px] font-medium text-[#1F1D1A]">
                网络代理
              </label>
              {config?.proxySource === 'env' && proxyUrl === config.proxyUrl && (
                <span className="text-[11px] text-[#968E82]">来自环境变量</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  id="proxy-url"
                  type="text"
                  value={proxyUrl}
                  onChange={(e) => {
                    setProxyUrl(e.target.value);
                    setProxyTestStatus('idle');
                  }}
                  placeholder="http://127.0.0.1:7890"
                  className="font-tabular w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4]/60 py-2 pr-8 pl-3 text-[13px] text-[#1F1D1A] placeholder:text-[#968E82] focus:border-[#A65D37] focus:bg-[#FFFFFF] focus:outline-none"
                />
                {proxyUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setProxyUrl('');
                      setProxyTestStatus('idle');
                    }}
                    aria-label="清空代理地址"
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-[#968E82] hover:text-[#1F1D1A]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleTestProxy()}
                disabled={proxyTestStatus === 'testing'}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2 text-[12px] font-medium text-[#645E55] transition-colors hover:border-[#D5CCB9] hover:text-[#1F1D1A] disabled:opacity-60"
              >
                {proxyTestStatus === 'testing' && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>测试代理</span>
              </button>
            </div>

            {proxyTestStatus === 'ok' && (
              <div className="flex items-center gap-1.5 text-[12px] text-[#4F6B52]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span className="font-tabular">{proxyTestMessage}</span>
              </div>
            )}
            {proxyTestStatus === 'fail' && (
              <div className="flex items-start gap-1.5 rounded-md border border-[#E5C6C2] bg-[#FBF0EE] px-3 py-2 text-[12px] text-[#9F3A32]">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="font-tabular whitespace-pre-wrap break-words leading-relaxed">
                  {proxyTestMessage}
                </span>
              </div>
            )}
          </div>

          {/* Local ASR (whisper.cpp) Section */}
          <div className="space-y-2 border-t border-[#E6E0D5] pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[#1F1D1A]">
                本地语音识别 (whisper.cpp)
              </span>
              {config?.asrStatus?.ready ? (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#4F6B52]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>已就绪</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#9F3A32]">
                  <AlertCircle className="h-3.5 w-3.5" />
                  <span>未就绪</span>
                </span>
              )}
            </div>

            {config?.asrStatus?.availableModels &&
            config.asrStatus.availableModels.length > 0 ? (
              <select
                aria-label="选择本地语音模型"
                value={asrModelPath}
                onChange={(e) => setAsrModelPath(e.target.value)}
                className="font-tabular w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4]/60 px-3 py-2 text-[12.5px] text-[#1F1D1A] focus:border-[#A65D37] focus:bg-[#FFFFFF] focus:outline-none"
              >
                {config.asrStatus.availableModels.map((m) => (
                  <option key={m.path} value={m.path}>
                    {m.name} ({m.sizeMb} MB)
                  </option>
                ))}
              </select>
            ) : (
              <div className="rounded-md border border-[#E5C6C2] bg-[#FBF0EE] px-3 py-2 text-[12px] leading-relaxed text-[#9F3A32]">
                {!config?.asrStatus?.binaryFound
                  ? '未检测到 whisper-cli 程序'
                  : '未在 ~/.summarize/cache/whisper-cpp/models/ 检测到 .bin 模型文件'}
              </div>
            )}
          </div>

          <div className="space-y-3 border-t border-[#E6E0D5] pt-4">
            <span className="block text-[12px] font-medium text-[#1F1D1A]">
              字幕翻译模型
            </span>

            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(PRESETS) as Array<Exclude<LlmPreset, 'custom'>>).map(
                (key) => {
                  const active = preset === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleSelectPreset(key)}
                      className={`rounded-md border px-2.5 py-1 text-[12px] font-medium transition-colors ${
                        active
                          ? 'border-[#A65D37] bg-[#F7EBE4] text-[#A65D37]'
                          : 'border-[#E6E0D5] bg-[#FAF8F4] text-[#645E55] hover:border-[#D5CCB9] hover:text-[#1F1D1A]'
                      }`}
                    >
                      {PRESETS[key].label}
                    </button>
                  );
                },
              )}
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="llm-base-url"
                  className="mb-1 block text-[12px] font-medium text-[#645E55]"
                >
                  Base URL
                </label>
                <input
                  id="llm-base-url"
                  type="text"
                  value={baseUrl}
                  onChange={(e) => {
                    setBaseUrl(e.target.value);
                    setTestStatus('idle');
                  }}
                  placeholder="https://api.openai.com/v1"
                  className="font-tabular w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4]/60 px-3 py-2 text-[13px] text-[#1F1D1A] placeholder:text-[#968E82] focus:border-[#A65D37] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="llm-api-key"
                  className="mb-1 block text-[12px] font-medium text-[#645E55]"
                >
                  API Key
                </label>
                <div className="relative">
                  <input
                    id="llm-api-key"
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => {
                      setApiKey(e.target.value);
                      setTestStatus('idle');
                    }}
                    placeholder={keyPlaceholder}
                    className="font-tabular w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4]/60 py-2 pr-9 pl-3 text-[13px] text-[#1F1D1A] placeholder:text-[#968E82] focus:border-[#A65D37] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-[#968E82] hover:text-[#1F1D1A]"
                  >
                    {showKey ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="llm-model"
                  className="mb-1 block text-[12px] font-medium text-[#645E55]"
                >
                  模型名称
                </label>
                <input
                  id="llm-model"
                  type="text"
                  value={model}
                  onChange={(e) => {
                    setModel(e.target.value);
                    setTestStatus('idle');
                  }}
                  placeholder="deepseek-chat"
                  className="font-tabular w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4]/60 px-3 py-2 text-[13px] text-[#1F1D1A] placeholder:text-[#968E82] focus:border-[#A65D37] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-2 pt-0.5">
              <button
                type="button"
                onClick={() => void handleTestConnection()}
                disabled={testStatus === 'testing'}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-2.5 py-1.5 text-[12px] font-medium text-[#645E55] transition-colors hover:border-[#D5CCB9] hover:text-[#1F1D1A] disabled:opacity-60"
              >
                {testStatus === 'testing' && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>测试模型连接</span>
              </button>

              {testStatus === 'ok' && (
                <div className="flex items-start gap-1.5 text-[12px] text-[#4F6B52]">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="break-words">{testMessage}</span>
                </div>
              )}
              {testStatus === 'fail' && (
                <div className="flex items-start gap-1.5 rounded-md border border-[#E5C6C2] bg-[#FBF0EE] px-3 py-2 text-[12px] text-[#9F3A32]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="font-tabular whitespace-pre-wrap break-words leading-relaxed">
                    {testMessage}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-[#E6E0D5] pt-3.5">
            <button
              type="button"
              onClick={() => {
                void onClear().then(onClose);
              }}
              className="text-[12px] text-[#968E82] transition-colors hover:text-[#9F3A32]"
            >
              清空全部配置
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md px-3 py-1.5 text-[13px] font-medium text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="rounded-md bg-[#A65D37] px-4 py-1.5 text-[13px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#8E4E2D] disabled:opacity-60"
              >
                {isSaving ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
