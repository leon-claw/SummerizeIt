'use client';

import {
  ArrowLeft,
  BookOpen,
  ExternalLink,
  Plus,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import Link from 'next/link';

export const REPO_GITHUB_URL = 'https://github.com/leon-claw/SummerizeIt';

interface TopBarProps {
  view: 'library' | 'reader';
  activeTitle?: string;
  demoMode?: boolean;
  canReextract?: boolean;
  isReextracting?: boolean;
  isLlmConfigured: boolean;
  hasProxy: boolean;
  onReextract?: () => void;
  onQuickImport?: () => void;
  onOpenModelConfig: () => void;
}

export function TopBar({
  view,
  activeTitle,
  demoMode = false,
  canReextract = false,
  isReextracting = false,
  isLlmConfigured,
  hasProxy,
  onReextract,
  onQuickImport,
  onOpenModelConfig,
}: TopBarProps) {
  const hasAnyConfig = isLlmConfigured || hasProxy;
  const statusTooltip = [
    `代理：${hasProxy ? '已配置' : '未配置'}`,
    `模型：${isLlmConfigured ? '已配置' : '未配置'}`,
  ].join(' · ');

  return (
    <header className="sticky top-0 z-30 h-[52px] border-b border-[#E6E0D5] bg-[#FAF8F4]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 px-5 lg:px-7">
        <div className="flex min-w-0 items-center gap-3">
          {view === 'reader' ? (
            <>
              <Link
                href="/"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-[13px] font-medium text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>视频库</span>
              </Link>
              <span className="h-3.5 w-px shrink-0 bg-[#E6E0D5]" aria-hidden="true" />
              <h1 className="font-editorial truncate text-[15px] font-medium text-[#1F1D1A]">
                {activeTitle}
              </h1>
            </>
          ) : (
            <Link href="/" className="inline-flex items-center gap-2 text-[#1F1D1A]">
              <BookOpen className="h-4 w-4 text-[#A65D37]" strokeWidth={1.75} />
              <span className="font-editorial text-[17px] font-semibold tracking-tight">
                SummarizeIt
              </span>
            </Link>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {demoMode ? (
            <>
              <span className="rounded-md border border-[#E6D9C5] bg-[#FBF6EC] px-2 py-0.5 text-[11.5px] font-medium text-[#7A4B24]">
                演示模式
              </span>
              <a
                href={REPO_GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#1F1D1A] transition-colors hover:border-[#A65D37] hover:text-[#A65D37]"
              >
                <span>本地部署</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </>
          ) : (
            <>
              {view === 'reader' && canReextract && onReextract && (
                <button
                  type="button"
                  onClick={onReextract}
                  disabled={isReextracting}
                  title="重新提取字幕、章节与封面"
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#645E55] transition-colors hover:border-[#D5CCB9] hover:bg-[#F3EFE7] hover:text-[#1F1D1A] disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isReextracting ? 'animate-spin text-[#A65D37]' : ''}`}
                  />
                  <span className="hidden sm:inline">
                    {isReextracting ? '重新提取中' : '重新提取'}
                  </span>
                </button>
              )}

              {view === 'reader' && (
                <Link
                  href="/?import=1"
                  onClick={onQuickImport}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#1F1D1A] transition-colors hover:border-[#D5CCB9] hover:bg-[#F3EFE7]"
                >
                  <Plus className="h-3.5 w-3.5 text-[#A65D37]" />
                  <span className="hidden sm:inline">导入视频</span>
                </Link>
              )}

              <button
                type="button"
                title={statusTooltip}
                onClick={onOpenModelConfig}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#1F1D1A] transition-colors hover:border-[#D5CCB9] hover:bg-[#F3EFE7]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#645E55]" />
                <span>设置</span>
                <span
                  aria-label={statusTooltip}
                  className={`h-1.5 w-1.5 rounded-full ${
                    hasAnyConfig ? 'bg-[#5F7A61]' : 'bg-[#C5BCA9]'
                  }`}
                />
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
