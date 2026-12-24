import { AlertCircle, Check, FileVideo, Link2, Loader2, RotateCcw, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { DemoStateMode } from '../types';

interface ImportBarProps {
  demoState: DemoStateMode;
  loadingStage: number; // 0, 1, 2
  loadingTargetLabel: string;
  errorMessage: string;
  inputFocusSignal: number;
  onSubmitUrl: (url: string) => void;
  onSubmitLocalFile: (fileName: string) => void;
  onCancelLoading: () => void;
  onRetryError: () => void;
  onDismissError: () => void;
}

const LOADING_STEPS = ['解析视频来源', '提取字幕与时间戳', '生成阅读页'];

export function ImportBar({
  demoState,
  loadingStage,
  loadingTargetLabel,
  errorMessage,
  inputFocusSignal,
  onSubmitUrl,
  onSubmitLocalFile,
  onCancelLoading,
  onRetryError,
  onDismissError,
}: ImportBarProps) {
  const [urlValue, setUrlValue] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const lastSignalRef = useRef(inputFocusSignal);

  if (lastSignalRef.current !== inputFocusSignal) {
    lastSignalRef.current = inputFocusSignal;
    queueMicrotask(() => textInputRef.current?.focus());
  }

  const isLoading = demoState === 'loading';
  const isError = demoState === 'error';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    onSubmitUrl(urlValue.trim() || 'https://www.youtube.com/watch?v=demo-architecture');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSubmitLocalFile(file.name);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (isLoading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onSubmitLocalFile(file.name);
    }
  };

  return (
    <section aria-label="导入视频">
      <form
        onSubmit={handleSubmit}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`flex items-center gap-2 rounded-lg border bg-[#FFFFFF] p-1.5 transition-all ${
          isDragging
            ? 'border-[#A65D37] ring-2 ring-[#A65D37]/15'
            : 'border-[#E6E0D5] focus-within:border-[#A65D37] focus-within:ring-2 focus-within:ring-[#A65D37]/12'
        }`}
      >
        <div className="flex flex-1 items-center gap-2.5 pl-3">
          <Link2 className="h-4 w-4 shrink-0 text-[#968E82]" />
          <input
            ref={textInputRef}
            type="text"
            value={urlValue}
            onChange={(e) => setUrlValue(e.target.value)}
            disabled={isLoading}
            placeholder="粘贴在线视频链接，或拖入本地视频文件…"
            className="w-full bg-transparent py-2 text-[14px] text-[#1F1D1A] placeholder:text-[#968E82] focus:outline-none disabled:opacity-60"
          />
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="video/*,audio/*"
          onChange={handleFileChange}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isLoading}
          title="选择本地视频文件"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-2 text-[13px] text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A] disabled:opacity-50"
        >
          <FileVideo className="h-4 w-4" />
          <span className="hidden sm:inline">本地文件</span>
        </button>

        <button
          type="submit"
          disabled={isLoading}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#A65D37] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#8E4E2D] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isLoading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>提取中</span>
            </>
          ) : (
            <span>开始提取</span>
          )}
        </button>
      </form>

      {isLoading && (
        <div className="mt-3 rounded-lg border border-[#E6E0D5] bg-[#FFFFFF] px-4 py-3.5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#A65D37]" />
              <span className="truncate text-[13px] font-medium text-[#1F1D1A]">
                {loadingTargetLabel || 'https://www.youtube.com/watch?v=demo'}
              </span>
            </div>
            <button
              type="button"
              onClick={onCancelLoading}
              className="shrink-0 text-[12px] font-medium text-[#645E55] transition-colors hover:text-[#1F1D1A]"
            >
              取消
            </button>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            {LOADING_STEPS.map((label, idx) => {
              const done = idx < loadingStage;
              const current = idx === loadingStage;
              return (
                <div key={label} className="space-y-1.5">
                  <div className="h-[2px] w-full overflow-hidden rounded-full bg-[#EDE8DF]">
                    <div
                      className={`h-full transition-all duration-500 ${
                        done
                          ? 'w-full bg-[#A65D37]'
                          : current
                            ? 'w-2/3 animate-pulse bg-[#A65D37]'
                            : 'w-0 bg-transparent'
                      }`}
                    />
                  </div>
                  <div className="flex items-center gap-1.5 text-[12px]">
                    {done ? (
                      <Check className="h-3 w-3 shrink-0 text-[#A65D37]" />
                    ) : (
                      <span
                        className={`font-tabular text-[11px] ${
                          current ? 'font-medium text-[#A65D37]' : 'text-[#968E82]'
                        }`}
                      >
                        {idx + 1}.
                      </span>
                    )}
                    <span
                      className={
                        done || current ? 'font-medium text-[#1F1D1A]' : 'text-[#968E82]'
                      }
                    >
                      {label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {isError && (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E5C6C2] bg-[#FBF0EE] px-4 py-3 text-[13px] text-[#9F3A32]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="truncate">{errorMessage}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onRetryError}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[12px] font-medium text-[#9F3A32] transition-colors hover:bg-[#9F3A32]/10"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重试</span>
            </button>
            <button
              type="button"
              onClick={onDismissError}
              aria-label="关闭提示"
              className="rounded p-1 text-[#9F3A32]/75 transition-colors hover:bg-[#9F3A32]/10 hover:text-[#9F3A32]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
