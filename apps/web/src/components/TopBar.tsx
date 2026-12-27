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

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.47.11-3.06 0 0 .97-.31 3.18 1.18a11.08 11.08 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.77.11 3.06.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.4-5.26 5.68.41.36.78 1.06.78 2.14 0 1.55-.01 2.79-.01 3.17 0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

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
                rel="noopener noreferrer"
                title="查看 GitHub 仓库与本地部署指南"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#1F1D1A] transition-colors hover:border-[#A65D37] hover:text-[#A65D37]"
              >
                <GitHubIcon className="h-3.5 w-3.5" />
                <span>GitHub</span>
                <ExternalLink className="h-3 w-3 opacity-65" />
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

              <a
                href={REPO_GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="在 GitHub 查看 SummarizeIt 仓库"
                title="查看 GitHub 仓库"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#645E55] transition-colors hover:border-[#D5CCB9] hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
              >
                <GitHubIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">GitHub</span>
              </a>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
