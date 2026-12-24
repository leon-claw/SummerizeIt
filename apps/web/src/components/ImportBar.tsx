'use client';

import {
  AlertCircle,
  Captions,
  Check,
  FileVideo,
  Link2,
  Loader2,
  RotateCcw,
  Settings,
  Upload,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { JobErrorCode, JobSnapshot } from '@summarizeit/shared';

interface ImportBarProps {
  activeJob: JobSnapshot | null;
  errorMessage: string | null;
  errorCode?: JobErrorCode | null;
  asrReady?: boolean;
  inputFocusSignal: number;
  onSubmitUrl: (url: string) => void;
  onSubmitLocalFile: (videoFile: File, subtitleFile?: File | null) => void;
  onCancelJob: () => void;
  onRetryError: () => void;
  onDismissError: () => void;
  onOpenSettings?: () => void;
}

const LOADING_STEPS = ['解析来源', '获取媒体与语音识别', '生成阅读页'];

export function ImportBar({
  activeJob,
  errorMessage,
  errorCode,
  asrReady = true,
  inputFocusSignal,
  onSubmitUrl,
  onSubmitLocalFile,
  onCancelJob,
  onRetryError,
  onDismissError,
  onOpenSettings,
}: ImportBarProps) {
  const [urlValue, setUrlValue] = useState('');
  const [pendingSubtitle, setPendingSubtitle] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const subInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const lastSignalRef = useRef(inputFocusSignal);

  if (lastSignalRef.current !== inputFocusSignal) {
    lastSignalRef.current = inputFocusSignal;
    queueMicrotask(() => textInputRef.current?.focus());
  }

  const isLoading = Boolean(
    activeJob && (activeJob.status === 'running' || activeJob.status === 'queued'),
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    const trimmed = urlValue.trim();
    if (!trimmed) {
      textInputRef.current?.focus();
      return;
    }
    onSubmitUrl(trimmed);
  };

  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSubmitLocalFile(file, pendingSubtitle);
      setPendingSubtitle(null);
      e.target.value = '';
    }
  };

  const handleSubtitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setPendingSubtitle(file);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (isLoading) return;
    const files = Array.from(e.dataTransfer.files);
    const sub = files.find((f) => /\.(srt|vtt)$/i.test(f.name)) ?? pendingSubtitle;
    const media = files.find((f) => !/\.(srt|vtt)$/i.test(f.name));
    if (media) {
      onSubmitLocalFile(media, sub);
      setPendingSubtitle(null);
    } else if (sub) {
      setPendingSubtitle(sub);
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
            placeholder="粘贴 YouTube / B站链接，或拖入本地视频文件…"
            className="w-full bg-transparent py-2 text-[14px] text-[#1F1D1A] placeholder:text-[#968E82] focus:outline-none disabled:opacity-60"
          />
        </div>

        <input
          ref={subInputRef}
          type="file"
          accept=".srt,.vtt,text/vtt"
          onChange={handleSubtitleChange}
          className="hidden"
        />
        <input
          ref={fileInputRef}
          type="file"
          accept="video/*,audio/*"
          onChange={handleVideoFileChange}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => subInputRef.current?.click()}
          disabled={isLoading}
          title={pendingSubtitle ? `已选字幕：${pendingSubtitle.name}` : '附带本地字幕 (.srt / .vtt)'}
          className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-2 text-[12px] transition-colors disabled:opacity-50 ${
            pendingSubtitle
              ? 'bg-[#F7EBE4] text-[#A65D37]'
              : 'text-[#968E82] hover:bg-[#F3EFE7] hover:text-[#1F1D1A]'
          }`}
        >
          <Captions className="h-4 w-4" />
          {pendingSubtitle && (
            <span className="hidden max-w-[90px] truncate sm:inline">
              {pendingSubtitle.name}
            </span>
          )}
        </button>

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
          disabled={isLoading || !urlValue.trim()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#A65D37] px-4 py-2 text-[13px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#8E4E2D] disabled:cursor-not-allowed disabled:opacity-50"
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

      {isLoading && activeJob && (
        <div className="mt-3 rounded-lg border border-[#E6E0D5] bg-[#FFFFFF] px-4 py-3.5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#A65D37]" />
              <span className="truncate text-[13px] font-medium text-[#1F1D1A]">
                {activeJob.stageLabel}
              </span>
              <span className="font-tabular shrink-0 text-[12px] text-[#968E82]">
                {Math.max(5, Math.min(99, activeJob.progress))}%
              </span>
            </div>
            <button
              type="button"
              onClick={onCancelJob}
              className="shrink-0 text-[12px] font-medium text-[#645E55] transition-colors hover:text-[#1F1D1A]"
            >
              取消
            </button>
          </div>

          <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-full bg-[#EDE8DF]">
            <div
              className="h-full bg-[#A65D37] transition-all duration-300"
              style={{ width: `${Math.max(5, Math.min(100, activeJob.progress))}%` }}
            />
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-2">
            {LOADING_STEPS.map((label, idx) => {
              const done = idx < activeJob.stageIndex;
              const current = idx === activeJob.stageIndex;
              return (
                <div key={label} className="flex items-center gap-1.5 text-[12px]">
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
              );
            })}
          </div>
        </div>
      )}

      {errorMessage && !isLoading && (() => {
        const [headline, ...details] = errorMessage.split('\n');

        if (errorCode === 'UNSUPPORTED_URL') {
          return (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-[#E6D9C5] bg-[#FBF6EC] px-4 py-3.5 text-[#5D3C1D]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="space-y-1">
                    <p className="text-[13.5px] font-medium text-[#1F1D1A]">
                      该链接暂不支持直接提取
                    </p>
                    <p className="text-[12.5px] leading-relaxed text-[#645E55]">
                      可先将视频下载到本地后导入此处，应用会自动通过本地语音识别提取台词并生成精读页。
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#A65D37] px-3 py-1.5 text-[12.5px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#8E4E2D]"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>选择本地视频并语音提取</span>
                    </button>

                    {!asrReady && onOpenSettings && (
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#DCCEB8] bg-[#FFFFFF]/80 px-2.5 py-1.5 text-[12px] font-medium text-[#645E55] transition-colors hover:border-[#A65D37]/50 hover:text-[#1F1D1A]"
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>检查本地语音识别状态</span>
                      </button>
                    )}
                  </div>

                  <details className="pt-0.5 text-[12px] text-[#645E55]">
                    <summary className="cursor-pointer select-none text-[#968E82] hover:text-[#645E55]">
                      查看诊断详情
                    </summary>
                    <pre className="font-tabular mt-2 max-h-48 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded border border-[#E6D9C5] bg-[#FAF8F4] px-2.5 py-2 text-[11.5px] leading-relaxed text-[#645E55]">
                      {errorMessage}
                    </pre>
                  </details>
                </div>

                <button
                  type="button"
                  onClick={onDismissError}
                  aria-label="关闭提示"
                  className="shrink-0 rounded p-1 text-[#968E82] transition-colors hover:bg-[#1F1D1A]/5 hover:text-[#1F1D1A]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        }

        if (errorCode === 'ASR_NOT_READY') {
          return (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-[#E5C6C2] bg-[#FBF0EE] px-4 py-3 text-[#9F3A32]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-[13px] font-medium [overflow-wrap:anywhere]">
                      {headline}
                    </p>
                    {details.length > 0 && (
                      <p className="text-[12px] leading-relaxed text-[#7E2D27]">
                        {details.join(' ')}
                      </p>
                    )}
                    {onOpenSettings && (
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#E5C6C2] bg-[#FFFFFF]/80 px-2.5 py-1 text-[12px] font-medium text-[#9F3A32] transition-colors hover:bg-[#FFFFFF]"
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>打开设置查看语音识别状态</span>
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDismissError}
                  aria-label="关闭提示"
                  className="shrink-0 rounded p-1 text-[#9F3A32]/75 transition-colors hover:bg-[#9F3A32]/10 hover:text-[#9F3A32]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        }

        return (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-[#E5C6C2] bg-[#FBF0EE] px-4 py-3 text-[#9F3A32]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-[13px] font-medium [overflow-wrap:anywhere]">
                    {headline}
                  </p>
                  {details.length > 0 && (
                    <pre className="font-tabular max-h-52 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded border border-[#E5C6C2]/70 bg-[#FAF8F4]/70 px-2.5 py-2 text-[12px] leading-relaxed text-[#7E2D27]">
                      {details.join('\n')}
                    </pre>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {urlValue.trim() && (
                  <button
                    type="button"
                    onClick={onRetryError}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-[12px] font-medium text-[#9F3A32] transition-colors hover:bg-[#9F3A32]/10"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>重试</span>
                  </button>
                )}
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
          </div>
        );
      })()}
    </section>
  );
}
