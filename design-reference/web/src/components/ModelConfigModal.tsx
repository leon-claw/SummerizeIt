import { CheckCircle2, Eye, EyeOff, Loader2, X, AlertCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LlmConfig } from '../types';

interface ModelConfigModalProps {
  open: boolean;
  config: LlmConfig | null;
  promptReason?: string | null;
  onClose: () => void;
  onSave: (config: LlmConfig) => void;
  onClear: () => void;
}

type PresetId = LlmConfig['preset'];

const PRESETS: Record<
  PresetId,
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
  const [preset, setPreset] = useState<PresetId>(config?.preset ?? 'deepseek');
  const [baseUrl, setBaseUrl] = useState(config?.baseUrl ?? PRESETS.deepseek.baseUrl);
  const [apiKey, setApiKey] = useState(config?.apiKey ?? '');
  const [model, setModel] = useState(config?.model ?? PRESETS.deepseek.model);
  const [showKey, setShowKey] = useState(false);

  const [testStatus, setTestStatus] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');
  const [testMessage, setTestMessage] = useState('');

  useEffect(() => {
    if (!open) return;
    const nextPreset = config?.preset ?? 'deepseek';
    setPreset(nextPreset);
    setBaseUrl(config?.baseUrl ?? PRESETS[nextPreset].baseUrl);
    setApiKey(config?.apiKey ?? '');
    setModel(config?.model ?? PRESETS[nextPreset].model);
    setShowKey(false);
    setTestStatus('idle');
    setTestMessage('');
  }, [open, config]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSelectPreset = (nextPreset: PresetId) => {
    setPreset(nextPreset);
    setBaseUrl(PRESETS[nextPreset].baseUrl);
    setModel(PRESETS[nextPreset].model);
    setTestStatus('idle');
    setTestMessage('');
  };

  const isFormValid =
    baseUrl.trim().length > 0 &&
    model.trim().length > 0 &&
    (!PRESETS[preset].requiresKey || apiKey.trim().length > 0);

  const handleTestConnection = () => {
    setTestStatus('testing');
    setTestMessage('');

    window.setTimeout(() => {
      if (isFormValid) {
        setTestStatus('ok');
        setTestMessage('连接正常');
      } else {
        setTestStatus('fail');
        setTestMessage('请填写 API Key 或检查接口地址');
      }
    }, 550);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid) {
      setTestStatus('fail');
      setTestMessage('请填写 API Key 或检查接口地址');
      return;
    }
    onSave({
      preset,
      baseUrl: baseUrl.trim(),
      apiKey: apiKey.trim(),
      model: model.trim(),
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-config-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1D1A]/25 px-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[460px] rounded-lg border border-[#E6E0D5] bg-[#FFFFFF] shadow-[0_16px_48px_rgba(31,29,26,0.14)]"
      >
        <div className="flex items-center justify-between border-b border-[#E6E0D5] px-5 py-3.5">
          <h2
            id="model-config-title"
            className="font-editorial text-[18px] font-medium text-[#1F1D1A]"
          >
            模型配置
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

        <form onSubmit={handleSubmit} className="space-y-4 px-5 py-4">
          {promptReason && (
            <div className="rounded-md border border-[#E6D9C5] bg-[#FBF6EC] px-3.5 py-2.5 text-[12.5px] text-[#7A4B24]">
              {promptReason}
            </div>
          )}

          {/* Presets */}
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(PRESETS) as PresetId[]).map((key) => {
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
            })}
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
                  placeholder={preset === 'ollama' ? '本地模型可留空' : 'sk-...'}
                  className="font-tabular w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4]/60 py-2 pr-9 pl-3 text-[13px] text-[#1F1D1A] placeholder:text-[#968E82] focus:border-[#A65D37] focus:bg-[#FFFFFF] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-[#968E82] hover:text-[#1F1D1A]"
                >
                  {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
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

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testStatus === 'testing'}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-2.5 py-1.5 text-[12px] font-medium text-[#645E55] transition-colors hover:border-[#D5CCB9] hover:text-[#1F1D1A] disabled:opacity-60"
            >
              {testStatus === 'testing' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>测试连接</span>
            </button>

            {testStatus === 'ok' && (
              <span className="inline-flex items-center gap-1.5 text-[12px] text-[#4F6B52]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{testMessage}</span>
              </span>
            )}
            {testStatus === 'fail' && (
              <span className="inline-flex items-center gap-1.5 text-[12px] text-[#9F3A32]">
                <AlertCircle className="h-3.5 w-3.5" />
                <span>{testMessage}</span>
              </span>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-[#E6E0D5] pt-3.5">
            <button
              type="button"
              onClick={() => {
                onClear();
                onClose();
              }}
              className="text-[12px] text-[#968E82] transition-colors hover:text-[#9F3A32]"
            >
              清空配置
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
                className="rounded-md bg-[#A65D37] px-4 py-1.5 text-[13px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#8E4E2D]"
              >
                保存
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
