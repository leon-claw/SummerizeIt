'use client';

import { AlertCircle, Loader2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  LlmConfigInput,
  LlmConfigPublic,
  SummarizeVideoRequest,
  TranscriptLangMode,
  VideoDetail,
} from '@summarizeit/shared';
import {
  cancelJob,
  clearLlmConfig,
  fetchJob,
  fetchVideoDetail,
  reextractVideo,
  restoreNativeChapters,
  saveLlmConfig,
  triggerSummarize,
  triggerTranslation,
} from '../api/client';
import { ModelConfigModal } from './ModelConfigModal';
import { ReaderView } from './ReaderView';
import { TopBar } from './TopBar';

interface ReaderShellProps {
  initialVideo: VideoDetail;
  initialConfig: LlmConfigPublic;
  initialSeekSec: number;
}

export function ReaderShell({
  initialVideo,
  initialConfig,
  initialSeekSec,
}: ReaderShellProps) {
  const demoMode = Boolean(initialConfig.demoMode);
  const [video, setVideo] = useState<VideoDetail>(initialVideo);
  const [llmConfig, setLlmConfig] = useState<LlmConfigPublic>(initialConfig);

  const [isModelModalOpen, setIsModelModalOpen] = useState(false);
  const [modelPromptReason, setModelPromptReason] = useState<string | null>(null);
  const [pendingLangMode, setPendingLangMode] = useState<TranscriptLangMode | null>(null);
  const [pendingSummarizeOpts, setPendingSummarizeOpts] =
    useState<SummarizeVideoRequest | null>(null);

  const [langMode, setLangMode] = useState<TranscriptLangMode>('original');
  const [isTranslating, setIsTranslating] = useState(false);
  const [translateJobId, setTranslateJobId] = useState<string | null>(null);
  const [translationProgress, setTranslationProgress] = useState(0);
  const [translatedCount, setTranslatedCount] = useState(
    initialVideo.translatedCount ?? 0,
  );
  const [totalCount, setTotalCount] = useState(initialVideo.segments.length);
  const [translationError, setTranslationError] = useState<string | null>(null);

  const [isSummarizing, setIsSummarizing] = useState(false);
  const [summarizeJobId, setSummarizeJobId] = useState<string | null>(null);
  const [summarizeStageLabel, setSummarizeStageLabel] = useState('');
  const [summarizeProgress, setSummarizeProgress] = useState(0);
  const [summarizeError, setSummarizeError] = useState<string | null>(null);

  const [isReextracting, setIsReextracting] = useState(false);
  const [reextractJobId, setReextractJobId] = useState<string | null>(null);
  const [reextractLabel, setReextractLabel] = useState('');
  const [reextractProgress, setReextractProgress] = useState(0);
  const [reextractError, setReextractError] = useState<string | null>(null);

  const translatePollRef = useRef<number | null>(null);
  const summarizePollRef = useRef<number | null>(null);
  const reextractPollRef = useRef<number | null>(null);
  const lastFetchedTranslatedCountRef = useRef<number>(
    initialVideo.translatedCount ?? 0,
  );

  const stopTranslatePoll = useCallback(() => {
    if (translatePollRef.current !== null) {
      window.clearInterval(translatePollRef.current);
      translatePollRef.current = null;
    }
  }, []);

  const stopSummarizePoll = useCallback(() => {
    if (summarizePollRef.current !== null) {
      window.clearInterval(summarizePollRef.current);
      summarizePollRef.current = null;
    }
  }, []);

  const stopReextractPoll = useCallback(() => {
    if (reextractPollRef.current !== null) {
      window.clearInterval(reextractPollRef.current);
      reextractPollRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopTranslatePoll();
      stopSummarizePoll();
      stopReextractPoll();
    };
  }, [stopTranslatePoll, stopSummarizePoll, stopReextractPoll]);

  const startTranslation = useCallback(
    async (targetVideo: VideoDetail, desiredMode: TranscriptLangMode) => {
      stopTranslatePoll();
      setTranslationError(null);
      // Immediately switch view so cached & progressive Chinese paragraphs render live
      setLangMode(desiredMode);

      try {
        const res = await triggerTranslation(targetVideo.id);
        if (res.alreadyTranslated) {
          setVideo(res.video);
          setTranslatedCount(res.video.segments.length);
          setTotalCount(res.video.segments.length);
          setIsTranslating(false);
          return;
        }

        setIsTranslating(true);
        setTranslateJobId(res.job.id);
        setTranslationProgress(Math.max(5, res.job.progress));
        setTranslatedCount(res.job.translatedCount ?? targetVideo.translatedCount ?? 0);
        setTotalCount(res.job.totalCount ?? targetVideo.segments.length);
        lastFetchedTranslatedCountRef.current =
          res.job.translatedCount ?? targetVideo.translatedCount ?? 0;

        translatePollRef.current = window.setInterval(() => {
          void (async () => {
            try {
              const job = await fetchJob(res.job.id);
              setTranslationProgress(job.progress);
              if (typeof job.translatedCount === 'number') {
                setTranslatedCount(job.translatedCount);
              }
              if (typeof job.totalCount === 'number') {
                setTotalCount(job.totalCount);
              }

              // Progressive live refresh whenever a new batch has been persisted
              if (
                typeof job.translatedCount === 'number' &&
                job.translatedCount > lastFetchedTranslatedCountRef.current
              ) {
                lastFetchedTranslatedCountRef.current = job.translatedCount;
                const partial = await fetchVideoDetail(targetVideo.id);
                setVideo(partial);
              }

              if (job.status === 'completed') {
                stopTranslatePoll();
                const updated = await fetchVideoDetail(targetVideo.id);
                setVideo(updated);
                setTranslatedCount(updated.translatedCount ?? updated.segments.length);
                setTotalCount(updated.segments.length);
                setTranslationProgress(100);
                setIsTranslating(false);
                setTranslateJobId(null);
              } else if (job.status === 'failed' || job.status === 'cancelled') {
                stopTranslatePoll();
                setIsTranslating(false);
                setTranslateJobId(null);
                if (job.status === 'failed') {
                  setTranslationError(job.error || '字幕翻译失败');
                }
              }
            } catch (err) {
              stopTranslatePoll();
              setIsTranslating(false);
              setTranslateJobId(null);
              setTranslationError(
                err instanceof Error ? err.message : '翻译状态查询失败',
              );
            }
          })();
        }, 900);
      } catch (err) {
        setIsTranslating(false);
        setTranslateJobId(null);
        setTranslationError(err instanceof Error ? err.message : '发起翻译失败');
      }
    },
    [stopTranslatePoll],
  );

  const handleChangeLangMode = useCallback(
    (nextMode: TranscriptLangMode) => {
      if (nextMode === 'original') {
        setLangMode('original');
        return;
      }

      if (video.isTranslated) {
        setLangMode(nextMode);
        return;
      }

      if (isTranslating) {
        setLangMode(nextMode);
        return;
      }

      if (demoMode) {
        setTranslationError('演示模式仅展示已内置译文，本地部署后可接入任意大模型实时翻译');
        return;
      }

      if (!llmConfig.isConfigured) {
        setPendingLangMode(nextMode);
        setModelPromptReason('请先配置 OpenAI 兼容模型以启用字幕翻译');
        setIsModelModalOpen(true);
        return;
      }

      void startTranslation(video, nextMode);
    },
    [video, demoMode, isTranslating, llmConfig.isConfigured, startTranslation],
  );

  const handleCancelTranslation = useCallback(async () => {
    stopTranslatePoll();
    const id = translateJobId;
    setIsTranslating(false);
    setTranslateJobId(null);
    if (id) {
      await cancelJob(id).catch(() => {});
    }
  }, [stopTranslatePoll, translateJobId]);

  const startSummarize = useCallback(
    async (targetVideo: VideoDetail, options: SummarizeVideoRequest = {}) => {
      stopSummarizePoll();
      setSummarizeError(null);
      setIsSummarizing(true);
      setSummarizeProgress(10);
      setSummarizeStageLabel(
        options.regenerateChapters || !targetVideo.chapters?.length
          ? '正在分析逐字稿与自动分章…'
          : '正在生成 AI 精读总结…',
      );

      try {
        const res = await triggerSummarize(targetVideo.id, options);
        if (res.alreadySummarized) {
          setVideo(res.video);
          setIsSummarizing(false);
          setSummarizeProgress(100);
          return;
        }

        setSummarizeJobId(res.job.id);
        setSummarizeStageLabel(res.job.stageLabel || '正在生成 AI 精读总结…');
        setSummarizeProgress(Math.max(10, res.job.progress));

        summarizePollRef.current = window.setInterval(() => {
          void (async () => {
            try {
              const job = await fetchJob(res.job.id);
              setSummarizeStageLabel(job.stageLabel || '正在生成 AI 精读总结…');
              setSummarizeProgress(job.progress);

              if (job.status === 'completed') {
                stopSummarizePoll();
                const updated = await fetchVideoDetail(targetVideo.id);
                setVideo(updated);
                setSummarizeProgress(100);
                setIsSummarizing(false);
                setSummarizeJobId(null);
              } else if (job.status === 'failed' || job.status === 'cancelled') {
                stopSummarizePoll();
                setIsSummarizing(false);
                setSummarizeJobId(null);
                if (job.status === 'failed') {
                  setSummarizeError(job.error || 'AI 精读总结生成失败');
                }
              }
            } catch (err) {
              stopSummarizePoll();
              setIsSummarizing(false);
              setSummarizeJobId(null);
              setSummarizeError(
                err instanceof Error ? err.message : '精读任务状态查询失败',
              );
            }
          })();
        }, 850);
      } catch (err) {
        setIsSummarizing(false);
        setSummarizeJobId(null);
        setSummarizeError(
          err instanceof Error ? err.message : '发起 AI 精读总结失败',
        );
      }
    },
    [stopSummarizePoll],
  );

  const handleTriggerSummarize = useCallback(
    (options: SummarizeVideoRequest = {}) => {
      if (isSummarizing) return;

      if (demoMode) {
        setSummarizeError('演示模式仅展示已内置精读总结，本地部署后可接入大模型实时生成');
        return;
      }

      if (!llmConfig.isConfigured) {
        setPendingLangMode(null);
        setPendingSummarizeOpts(options);
        setModelPromptReason('请先配置 OpenAI 兼容模型以启用 AI 精读总结与自动分章');
        setIsModelModalOpen(true);
        return;
      }

      void startSummarize(video, options);
    },
    [isSummarizing, demoMode, llmConfig.isConfigured, startSummarize, video],
  );

  const handleCancelSummarize = useCallback(async () => {
    stopSummarizePoll();
    const id = summarizeJobId;
    setIsSummarizing(false);
    setSummarizeJobId(null);
    if (id) {
      await cancelJob(id).catch(() => {});
    }
  }, [stopSummarizePoll, summarizeJobId]);

  const handleRestoreNativeChapters = useCallback(async () => {
    if (demoMode) return;
    setSummarizeError(null);
    try {
      const restored = await restoreNativeChapters(video.id);
      setVideo(restored);
    } catch (err) {
      setSummarizeError(
        err instanceof Error ? err.message : '恢复原生章节失败',
      );
    }
  }, [demoMode, video.id]);

  const handleReextract = useCallback(async () => {
    if (!video.sourceUrl || isReextracting) return;
    stopReextractPoll();
    stopTranslatePoll();
    stopSummarizePoll();
    setIsTranslating(false);
    setIsSummarizing(false);
    setSummarizeError(null);
    setReextractError(null);
    setIsReextracting(true);
    setReextractProgress(8);
    setReextractLabel('正在重新提取字幕、章节与封面…');

    try {
      const job = await reextractVideo(video.id);
      setReextractJobId(job.id);
      reextractPollRef.current = window.setInterval(() => {
        void (async () => {
          try {
            const latest = await fetchJob(job.id);
            setReextractLabel(latest.stageLabel || '正在重新提取…');
            setReextractProgress(latest.progress);
            if (latest.status === 'completed') {
              stopReextractPoll();
              const fresh = await fetchVideoDetail(video.id);
              setVideo(fresh);
              setLangMode('original');
              setTranslatedCount(fresh.translatedCount ?? 0);
              setTotalCount(fresh.segments.length);
              setIsReextracting(false);
              setReextractJobId(null);
            } else if (latest.status === 'failed' || latest.status === 'cancelled') {
              stopReextractPoll();
              setIsReextracting(false);
              setReextractJobId(null);
              if (latest.status === 'failed') {
                setReextractError(latest.error || '重新提取失败');
              }
            }
          } catch (err) {
            stopReextractPoll();
            setIsReextracting(false);
            setReextractJobId(null);
            setReextractError(
              err instanceof Error ? err.message : '重新提取状态查询失败',
            );
          }
        })();
      }, 700);
    } catch (err) {
      setIsReextracting(false);
      setReextractJobId(null);
      setReextractError(err instanceof Error ? err.message : '发起重新提取失败');
    }
  }, [
    video.id,
    video.sourceUrl,
    isReextracting,
    stopReextractPoll,
    stopTranslatePoll,
    stopSummarizePoll,
  ]);

  const handleCancelReextract = useCallback(async () => {
    stopReextractPoll();
    const id = reextractJobId;
    setIsReextracting(false);
    setReextractJobId(null);
    if (id) {
      await cancelJob(id).catch(() => {});
    }
  }, [stopReextractPoll, reextractJobId]);

  const handleSaveModelConfig = useCallback(
    async (input: LlmConfigInput) => {
      const saved = await saveLlmConfig(input);
      setLlmConfig(saved);
      setIsModelModalOpen(false);
      setModelPromptReason(null);

      if (pendingLangMode && saved.isConfigured) {
        const mode = pendingLangMode;
        setPendingLangMode(null);
        await startTranslation(video, mode);
      } else if (pendingSummarizeOpts && saved.isConfigured) {
        const opts = pendingSummarizeOpts;
        setPendingSummarizeOpts(null);
        await startSummarize(video, opts);
      }
    },
    [pendingLangMode, pendingSummarizeOpts, video, startTranslation, startSummarize],
  );

  const handleClearModelConfig = useCallback(async () => {
    const cleared = await clearLlmConfig();
    setLlmConfig(cleared);
    setPendingLangMode(null);
    setPendingSummarizeOpts(null);
  }, []);

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#1F1D1A]">
      <TopBar
        view="reader"
        demoMode={demoMode}
        activeTitle={video.title}
        canReextract={!demoMode && Boolean(video.sourceUrl)}
        isReextracting={isReextracting}
        isLlmConfigured={llmConfig.isConfigured}
        hasProxy={Boolean(llmConfig.proxyUrl)}
        onReextract={() => void handleReextract()}
        onOpenModelConfig={() => {
          setModelPromptReason(null);
          setPendingLangMode(null);
          setIsModelModalOpen(true);
        }}
      />

      {isReextracting && (
        <div className="border-b border-[#E6E0D5] bg-[#FBF6EC] px-6 py-2 text-[12.5px] text-[#7A4B24]">
          <div className="mx-auto flex max-w-[1440px] items-center justify-center gap-3">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#A65D37]" />
              <span>{reextractLabel}</span>
              <span className="font-tabular text-[#968E82]">
                {Math.max(5, Math.min(99, reextractProgress))}%
              </span>
            </span>
            <button
              type="button"
              onClick={() => void handleCancelReextract()}
              className="text-[12px] text-[#645E55] hover:text-[#1F1D1A]"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {reextractError && (
        <div
          role="alert"
          className="border-b border-[#E5C6C2] bg-[#FBF0EE] px-6 py-2.5 text-[12.5px] text-[#9F3A32]"
        >
          <div className="mx-auto flex max-w-[1440px] items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="font-tabular whitespace-pre-wrap break-words leading-relaxed">
                {reextractError}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setReextractError(null)}
              aria-label="关闭重新提取错误"
              className="shrink-0 rounded p-0.5 hover:bg-[#9F3A32]/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <ReaderView
        video={video}
        demoMode={demoMode}
        initialSeekSec={initialSeekSec}
        langMode={langMode}
        isTranslating={isTranslating}
        translationProgress={translationProgress}
        translatedCount={translatedCount}
        totalCount={totalCount}
        translationError={translationError}
        isSummarizing={isSummarizing}
        summarizeStageLabel={summarizeStageLabel}
        summarizeProgress={summarizeProgress}
        summarizeError={summarizeError}
        onChangeLangMode={handleChangeLangMode}
        onCancelTranslation={() => void handleCancelTranslation()}
        onDismissTranslationError={() => setTranslationError(null)}
        onTriggerSummarize={handleTriggerSummarize}
        onCancelSummarize={() => void handleCancelSummarize()}
        onDismissSummarizeError={() => setSummarizeError(null)}
        onRestoreNativeChapters={() => void handleRestoreNativeChapters()}
      />

      {!demoMode && (
        <ModelConfigModal
          open={isModelModalOpen}
          config={llmConfig}
          promptReason={modelPromptReason}
          onClose={() => {
            setIsModelModalOpen(false);
            setModelPromptReason(null);
            setPendingLangMode(null);
            setPendingSummarizeOpts(null);
          }}
          onSave={handleSaveModelConfig}
          onClear={handleClearModelConfig}
          onConfigUpdated={setLlmConfig}
        />
      )}
    </div>
  );
}
