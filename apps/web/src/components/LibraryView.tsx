'use client';

import {
  BookMarked,
  ExternalLink,
  Languages,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { formatTime, type JobErrorCode, type JobSnapshot, type VideoSummary } from '@summarizeit/shared';
import { withBasePath } from '../api/client';
import { formatRelativeTime } from '../utils/formatRelativeTime';
import { ImportBar } from './ImportBar';
import { REPO_GITHUB_URL } from './TopBar';

interface LibraryViewProps {
  videos: VideoSummary[];
  demoMode?: boolean;
  isLoadingList: boolean;
  isSeedingDemo?: boolean;
  activeJob: JobSnapshot | null;
  errorMessage: string | null;
  errorCode?: JobErrorCode | null;
  asrReady?: boolean;
  noticeMessage?: string | null;
  inputFocusSignal: number;
  onDeleteVideo: (id: string) => void;
  onSubmitUrl: (url: string) => void;
  onSubmitLocalFile: (videoFile: File, subtitleFile?: File | null) => void;
  onCancelJob: () => void;
  onRetryError: () => void;
  onDismissError: () => void;
  onDismissNotice?: () => void;
  onOpenSettings?: () => void;
  onSeedDemo?: () => void;
}

type SourceFilter = 'all' | 'youtube' | 'bilibili' | 'local';

const COVER_PALETTE: Record<
  VideoSummary['coverTone'],
  { bg: string; stroke: string; accent: string }
> = {
  ochre: { bg: '#EFE6D8', stroke: '#D5C3AA', accent: '#A65D37' },
  slate: { bg: '#E7ECEE', stroke: '#C6D1D6', accent: '#48606E' },
  sage: { bg: '#E6ECE4', stroke: '#C4D2BF', accent: '#4F6B52' },
  plum: { bg: '#ECE7EA', stroke: '#CFC3CA', accent: '#6B5260' },
};

function VideoCoverThumbnail({ video }: { video: VideoSummary }) {
  const [imgFailed, setImgFailed] = useState(false);
  const palette = COVER_PALETTE[video.coverTone] ?? COVER_PALETTE.ochre;
  const pct =
    video.durationSec > 0
      ? Math.min(100, Math.round((video.lastPositionSec / video.durationSec) * 100))
      : 0;

  const showImg = Boolean(video.thumbnailUrl) && !imgFailed;
  const resolvedThumbUrl = video.thumbnailUrl
    ? withBasePath(video.thumbnailUrl)
    : undefined;

  return (
    <div
      className="relative h-[80px] w-[142px] shrink-0 overflow-hidden rounded border border-[#E6E0D5]"
      style={{ backgroundColor: palette.bg }}
    >
      {showImg ? (
        <img
          src={resolvedThumbUrl}
          alt=""
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      ) : (
        <svg viewBox="0 0 142 80" className="h-full w-full" aria-hidden="true">
          <line
            x1="15"
            y1="20"
            x2="78"
            y2="20"
            stroke={palette.accent}
            strokeWidth="2.5"
            strokeLinecap="round"
            opacity="0.7"
          />
          <line
            x1="15"
            y1="32"
            x2="114"
            y2="32"
            stroke={palette.stroke}
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line
            x1="15"
            y1="42"
            x2="100"
            y2="42"
            stroke={palette.stroke}
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line
            x1="15"
            y1="52"
            x2="66"
            y2="52"
            stroke={palette.stroke}
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle
            cx="116"
            cy="20"
            r="7"
            fill="none"
            stroke={palette.accent}
            strokeWidth="1.5"
            opacity="0.55"
          />
        </svg>
      )}

      {video.durationSec > 0 && (
        <span className="font-tabular absolute right-1.5 bottom-2 rounded bg-[#1F1D1A]/80 px-1.5 py-0.5 text-[10px] leading-none text-[#FAF8F4]">
          {formatTime(video.durationSec)}
        </span>
      )}

      <div className="absolute right-0 bottom-0 left-0 h-[2.5px] bg-[#1F1D1A]/15">
        <div className="h-full bg-[#A65D37]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function LibraryView({
  videos,
  demoMode = false,
  isLoadingList,
  isSeedingDemo = false,
  activeJob,
  errorMessage,
  errorCode,
  asrReady,
  noticeMessage,
  inputFocusSignal,
  onDeleteVideo,
  onSubmitUrl,
  onSubmitLocalFile,
  onCancelJob,
  onRetryError,
  onDismissError,
  onDismissNotice,
  onOpenSettings,
  onSeedDemo,
}: LibraryViewProps) {
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredVideos = useMemo(() => {
    const q = query.trim().toLowerCase();
    return videos.filter((v) => {
      if (!demoMode) {
        if (sourceFilter === 'youtube' && v.sourceType !== 'youtube') return false;
        if (sourceFilter === 'bilibili' && v.sourceType !== 'bilibili') return false;
        if (sourceFilter === 'local' && v.sourceType !== 'local') return false;
      }
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        v.sourceLabel.toLowerCase().includes(q) ||
        (v.channel?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [videos, query, sourceFilter, demoMode]);

  return (
    <main className="mx-auto max-w-[860px] px-5 pt-10 pb-20 sm:px-6">
      {demoMode ? (
        <section
          aria-label="在线演示说明"
          className="flex flex-col justify-between gap-4 rounded-lg border border-[#E6D9C5] bg-[#FBF6EC] px-5 py-4 sm:flex-row sm:items-center"
        >
          <div className="min-w-0 space-y-1">
            <h2 className="font-editorial text-[17px] font-medium text-[#1F1D1A]">
              在线精读演示
            </h2>
            <p className="text-[13px] leading-relaxed text-[#645E55]">
              下方内置已完成提取、中英双语翻译与 AI 精读总结的精选视频，可直接体验精读导读、章节定位、点击同步、双语切换、搜索与导出；本地自部署可解锁任意 YouTube / B站与纯视频离线语音识别。
            </p>
          </div>
          <a
            href={REPO_GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md bg-[#A65D37] px-3.5 py-2 text-[12.5px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#8E4E2D]"
          >
            <span>GitHub 本地部署</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </section>
      ) : (
        <ImportBar
          activeJob={activeJob}
          errorMessage={errorMessage}
          errorCode={errorCode}
          asrReady={asrReady}
          inputFocusSignal={inputFocusSignal}
          onSubmitUrl={onSubmitUrl}
          onSubmitLocalFile={onSubmitLocalFile}
          onCancelJob={onCancelJob}
          onRetryError={onRetryError}
          onDismissError={onDismissError}
          onOpenSettings={onOpenSettings}
        />
      )}

      {noticeMessage && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-[#E6D9C5] bg-[#FBF6EC] px-4 py-2.5 text-[13px] text-[#7A4B24]">
          <span>{noticeMessage}</span>
          {onDismissNotice && (
            <button
              type="button"
              onClick={onDismissNotice}
              aria-label="关闭通知"
              className="rounded p-0.5 hover:bg-[#7A4B24]/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {isLoadingList ? (
        <div className="mt-16 flex items-center justify-center gap-2 border-t border-[#E6E0D5] pt-16 text-[13px] text-[#645E55]">
          <Loader2 className="h-4 w-4 animate-spin text-[#A65D37]" />
          <span>正在加载历史记录…</span>
        </div>
      ) : videos.length === 0 ? (
        <div className="mt-16 border-t border-[#E6E0D5] pt-16 text-center">
          <BookMarked className="mx-auto h-6 w-6 text-[#C5BCA9]" strokeWidth={1.5} />
          <p className="font-editorial mt-3 text-[18px] text-[#645E55]">
            暂无阅读记录
          </p>
          {!demoMode && onSeedDemo && (
            <button
              type="button"
              disabled={isSeedingDemo}
              onClick={onSeedDemo}
              className="mt-5 inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FFFFFF] px-3.5 py-2 text-[13px] font-medium text-[#1F1D1A] transition-colors hover:border-[#A65D37] hover:text-[#A65D37] disabled:opacity-60"
            >
              {isSeedingDemo ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#A65D37]" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-[#A65D37]" />
              )}
              <span>{isSeedingDemo ? '正在加载示例…' : '加载内置示例视频体验'}</span>
            </button>
          )}
        </div>
      ) : (
        <section className="mt-10" aria-label={demoMode ? '内置示例' : '历史记录'}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E0D5] pb-3">
            <div className="flex items-center gap-4">
              <div className="flex items-baseline gap-2">
                <h2 className="text-[13px] font-medium tracking-wide text-[#645E55]">
                  {demoMode ? '内置示例' : '历史记录'}
                </h2>
                <span className="font-tabular text-[12px] text-[#968E82]">
                  {filteredVideos.length}
                </span>
              </div>

              {!demoMode && (
                <div className="inline-flex items-center gap-1">
                  {(
                    [
                      { id: 'all', label: '全部' },
                      { id: 'youtube', label: 'YouTube' },
                      { id: 'bilibili', label: 'B站' },
                      { id: 'local', label: '本地' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSourceFilter(tab.id)}
                      className={`rounded px-2 py-0.5 text-[12px] transition-colors ${
                        sourceFilter === tab.id
                          ? 'bg-[#F3EFE7] font-medium text-[#1F1D1A]'
                          : 'text-[#968E82] hover:text-[#645E55]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 border-b border-transparent pb-0.5 focus-within:border-[#A65D37]">
              <Search className="h-3.5 w-3.5 text-[#968E82]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="筛选标题或作者"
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
                    ? Math.min(
                        100,
                        Math.round((video.lastPositionSec / video.durationSec) * 100),
                      )
                    : 0;
                const isConfirming = confirmDeleteId === video.id;
                const chapterCount = video.chapters?.length ?? 0;

                return (
                  <li key={video.id} className="group relative flex items-center gap-3">
                    <Link
                      href={`/videos/${encodeURIComponent(video.id)}`}
                      className="-mx-3 flex min-w-0 flex-1 items-center gap-4 rounded-md px-3 py-4 transition-colors hover:bg-[#F3EFE7]/75 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A65D37]/30"
                    >
                      <VideoCoverThumbnail video={video} />

                      <div className="min-w-0 flex-1">
                        <h3 className="font-editorial line-clamp-2 text-[17px] leading-snug font-medium text-[#1F1D1A] transition-colors group-hover:text-[#A65D37]">
                          {video.title}
                        </h3>
                        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#645E55]">
                          <span>{video.channel || video.sourceLabel}</span>
                          <span aria-hidden="true" className="text-[#C5BCA9]">
                            ·
                          </span>
                          <span className="font-tabular">{video.segmentCount} 段</span>
                          {chapterCount > 0 && (
                            <>
                              <span aria-hidden="true" className="text-[#C5BCA9]">
                                ·
                              </span>
                              <span className="font-tabular">{chapterCount} 章节</span>
                            </>
                          )}
                          {!demoMode && (
                            <>
                              <span aria-hidden="true" className="text-[#C5BCA9]">
                                ·
                              </span>
                              <span>{formatRelativeTime(video.updatedAt)}</span>
                            </>
                          )}
                          <span aria-hidden="true" className="text-[#C5BCA9]">
                            ·
                          </span>
                          <span className="font-tabular">
                            {progressPct >= 99
                              ? '已看完'
                              : progressPct > 0
                                ? `已看 ${progressPct}%`
                                : '未开始'}
                          </span>
                          {video.isTranslated && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-[#F5EEDB] px-1.5 py-0.5 text-[10.5px] font-medium text-[#A65D37]">
                              <Languages className="h-3 w-3" />
                              <span>中</span>
                            </span>
                          )}
                          {video.isSummarized && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-[#F7EBE4] px-1.5 py-0.5 text-[10.5px] font-medium text-[#A65D37]">
                              <Sparkles className="h-3 w-3" />
                              <span>精读</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </Link>

                    {!demoMode && (
                      <div className="shrink-0 pl-1">
                        {isConfirming ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                onDeleteVideo(video.id);
                              }}
                              className="rounded bg-[#9F3A32] px-2 py-1 text-[11px] font-medium text-[#FAF8F4] transition-colors hover:bg-[#822E27]"
                            >
                              确认删除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-2 py-1 text-[11px] text-[#645E55] hover:bg-[#F3EFE7]"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={`删除 ${video.title}`}
                            onClick={() => setConfirmDeleteId(video.id)}
                            className="rounded p-2 text-[#968E82] opacity-0 transition-all group-hover:opacity-100 hover:bg-[#E6E0D5]/60 hover:text-[#9F3A32] focus:opacity-100"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    )}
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
