import { BookMarked, Search, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { DemoStateMode, VideoRecord } from '../types';
import { formatTime } from '../utils/time';
import { ImportBar } from './ImportBar';

interface LibraryViewProps {
  videos: VideoRecord[];
  demoState: DemoStateMode;
  loadingStage: number;
  loadingTargetLabel: string;
  errorMessage: string;
  inputFocusSignal: number;
  onSelectVideo: (id: string) => void;
  onDeleteVideo: (id: string) => void;
  onSubmitUrl: (url: string) => void;
  onSubmitLocalFile: (fileName: string) => void;
  onCancelLoading: () => void;
  onRetryError: () => void;
  onDismissError: () => void;
}

const COVER_PALETTE: Record<
  VideoRecord['coverTone'],
  { bg: string; stroke: string; accent: string }
> = {
  ochre: { bg: '#EFE6D8', stroke: '#D5C3AA', accent: '#A65D37' },
  slate: { bg: '#E7ECEE', stroke: '#C6D1D6', accent: '#48606E' },
  sage: { bg: '#E6ECE4', stroke: '#C4D2BF', accent: '#4F6B52' },
  plum: { bg: '#ECE7EA', stroke: '#CFC3CA', accent: '#6B5260' },
};

function VideoCoverThumbnail({ video }: { video: VideoRecord }) {
  const palette = COVER_PALETTE[video.coverTone];
  const pct =
    video.durationSec > 0
      ? Math.min(100, Math.round((video.lastPositionSec / video.durationSec) * 100))
      : 0;

  return (
    <div
      className="relative h-[74px] w-[132px] shrink-0 overflow-hidden rounded border border-[#E6E0D5]"
      style={{ backgroundColor: palette.bg }}
    >
      <svg
        viewBox="0 0 132 74"
        className="h-full w-full"
        aria-hidden="true"
      >
        <line x1="14" y1="18" x2="72" y2="18" stroke={palette.accent} strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
        <line x1="14" y1="29" x2="106" y2="29" stroke={palette.stroke} strokeWidth="2" strokeLinecap="round" />
        <line x1="14" y1="38" x2="94" y2="38" stroke={palette.stroke} strokeWidth="2" strokeLinecap="round" />
        <line x1="14" y1="47" x2="62" y2="47" stroke={palette.stroke} strokeWidth="2" strokeLinecap="round" />
        <circle cx="108" cy="18" r="7" fill="none" stroke={palette.accent} strokeWidth="1.5" opacity="0.55" />
      </svg>

      <span className="font-tabular absolute right-1.5 bottom-2 rounded bg-[#1F1D1A]/75 px-1.5 py-0.5 text-[10px] leading-none text-[#FAF8F4]">
        {formatTime(video.durationSec)}
      </span>

      <div className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#1F1D1A]/10">
        <div
          className="h-full bg-[#A65D37]"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function LibraryView({
  videos,
  demoState,
  loadingStage,
  loadingTargetLabel,
  errorMessage,
  inputFocusSignal,
  onSelectVideo,
  onDeleteVideo,
  onSubmitUrl,
  onSubmitLocalFile,
  onCancelLoading,
  onRetryError,
  onDismissError,
}: LibraryViewProps) {
  const [query, setQuery] = useState('');

  const showEmpty = demoState === 'empty' || videos.length === 0;

  const filteredVideos = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.sourceLabel.toLowerCase().includes(q),
    );
  }, [videos, query]);

  return (
    <main className="mx-auto max-w-[820px] px-5 pt-10 pb-20 sm:px-6">
      <ImportBar
        demoState={demoState}
        loadingStage={loadingStage}
        loadingTargetLabel={loadingTargetLabel}
        errorMessage={errorMessage}
        inputFocusSignal={inputFocusSignal}
        onSubmitUrl={onSubmitUrl}
        onSubmitLocalFile={onSubmitLocalFile}
        onCancelLoading={onCancelLoading}
        onRetryError={onRetryError}
        onDismissError={onDismissError}
      />

      {showEmpty ? (
        <div className="mt-16 border-t border-[#E6E0D5] pt-16 text-center">
          <BookMarked className="mx-auto h-6 w-6 text-[#C5BCA9]" strokeWidth={1.5} />
          <p className="font-editorial mt-3 text-[18px] text-[#645E55]">
            暂无阅读记录
          </p>
        </div>
      ) : (
        <section className="mt-10" aria-label="历史记录">
          <div className="flex items-center justify-between gap-4 border-b border-[#E6E0D5] pb-3">
            <div className="flex items-baseline gap-2">
              <h2 className="text-[13px] font-medium tracking-wide text-[#645E55]">
                历史记录
              </h2>
              <span className="font-tabular text-[12px] text-[#968E82]">
                {filteredVideos.length}
              </span>
            </div>

            <div className="flex items-center gap-1.5 border-b border-transparent pb-0.5 focus-within:border-[#A65D37]">
              <Search className="h-3.5 w-3.5 text-[#968E82]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="筛选记录"
                className="w-36 bg-transparent text-[13px] text-[#1F1D1A] placeholder:text-[#968E82] focus:outline-none sm:w-44"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清除筛选"
                  className="text-[#968E82] hover:text-[#1F1D1A]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {filteredVideos.length === 0 ? (
            <div className="py-12 text-center text-[14px] text-[#968E82]">
              没有匹配的记录
            </div>
          ) : (
            <ul className="divide-y divide-[#E6E0D5]">
              {filteredVideos.map((video) => {
                const progressPct =
                  video.durationSec > 0
                    ? Math.min(100, Math.round((video.lastPositionSec / video.durationSec) * 100))
                    : 0;

                return (
                  <li key={video.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectVideo(video.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectVideo(video.id);
                        }
                      }}
                      className="group -mx-3 flex cursor-pointer items-center gap-4 rounded-md px-3 py-4 transition-colors hover:bg-[#F3EFE7]/75 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A65D37]/30"
                    >
                      <VideoCoverThumbnail video={video} />

                      <div className="min-w-0 flex-1">
                        <h3 className="font-editorial line-clamp-2 text-[17px] leading-snug font-medium text-[#1F1D1A] transition-colors group-hover:text-[#A65D37]">
                          {video.title}
                        </h3>
                        <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[#645E55]">
                          <span>{video.sourceLabel}</span>
                          <span aria-hidden="true" className="text-[#C5BCA9]">·</span>
                          <span>{video.lastReadLabel}</span>
                          <span aria-hidden="true" className="text-[#C5BCA9]">·</span>
                          <span className="font-tabular">
                            {progressPct >= 99
                              ? '已看完'
                              : progressPct > 0
                                ? `已看 ${progressPct}%`
                                : '未开始'}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        aria-label={`删除 ${video.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteVideo(video.id);
                        }}
                        className="rounded p-2 text-[#968E82] opacity-0 transition-all group-hover:opacity-100 hover:bg-[#E6E0D5]/60 hover:text-[#9F3A32] focus:opacity-100"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
