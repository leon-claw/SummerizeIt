import { ArrowLeft, BookOpen, Plus, SlidersHorizontal } from 'lucide-react';
import type { DemoStateMode } from '../types';

interface TopBarProps {
  view: 'library' | 'reader';
  activeTitle?: string;
  demoState: DemoStateMode;
  isLlmConfigured: boolean;
  onChangeDemoState: (mode: DemoStateMode) => void;
  onBackToLibrary: () => void;
  onQuickImport: () => void;
  onOpenModelConfig: () => void;
}

const DEMO_OPTIONS: { value: DemoStateMode; label: string }[] = [
  { value: 'ready', label: '正常' },
  { value: 'empty', label: '空状态' },
  { value: 'loading', label: '加载中' },
  { value: 'error', label: '错误' },
];

export function TopBar({
  view,
  activeTitle,
  demoState,
  isLlmConfigured,
  onChangeDemoState,
  onBackToLibrary,
  onQuickImport,
  onOpenModelConfig,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-[52px] border-b border-[#E6E0D5] bg-[#FAF8F4]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 px-5 lg:px-7">
        <div className="flex min-w-0 items-center gap-3">
          {view === 'reader' ? (
            <>
              <button
                type="button"
                onClick={onBackToLibrary}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-[13px] font-medium text-[#645E55] transition-colors hover:bg-[#F3EFE7] hover:text-[#1F1D1A]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>视频库</span>
              </button>
              <span className="h-3.5 w-px shrink-0 bg-[#E6E0D5]" aria-hidden="true" />
              <h1 className="font-editorial truncate text-[15px] font-medium text-[#1F1D1A]">
                {activeTitle}
              </h1>
            </>
          ) : (
            <button
              type="button"
              onClick={onBackToLibrary}
              className="inline-flex items-center gap-2 text-[#1F1D1A]"
            >
              <BookOpen className="h-4 w-4 text-[#A65D37]" strokeWidth={1.75} />
              <span className="font-editorial text-[17px] font-semibold tracking-tight">
                SummarizeIt
              </span>
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {view === 'reader' && (
            <button
              type="button"
              onClick={onQuickImport}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#1F1D1A] transition-colors hover:border-[#D5CCB9] hover:bg-[#F3EFE7]"
            >
              <Plus className="h-3.5 w-3.5 text-[#A65D37]" />
              <span>导入视频</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenModelConfig}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#1F1D1A] transition-colors hover:border-[#D5CCB9] hover:bg-[#F3EFE7]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#645E55]" />
            <span>模型</span>
            <span
              aria-label={isLlmConfigured ? '已配置模型' : '未配置模型'}
              className={`h-1.5 w-1.5 rounded-full ${
                isLlmConfigured ? 'bg-[#5F7A61]' : 'bg-[#C5BCA9]'
              }`}
            />
          </button>

          {/* Prototype state switcher for visual inspection only */}
          <div
            className="hidden items-center rounded-md border border-[#E6E0D5] bg-[#F3EFE7]/75 p-0.5 sm:inline-flex"
            aria-label="原型视觉状态切换"
          >
            <span className="px-2 text-[11px] text-[#968E82]">状态</span>
            {DEMO_OPTIONS.map((opt) => {
              const active = demoState === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeDemoState(opt.value)}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[#FFFFFF] text-[#1F1D1A] shadow-[0_1px_2px_rgba(31,29,26,0.06)]'
                      : 'text-[#645E55] hover:text-[#1F1D1A]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </header>
  );
}
