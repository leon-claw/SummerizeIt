'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  JobErrorCode,
  JobSnapshot,
  LlmConfigInput,
  LlmConfigPublic,
  VideoSummary,
} from '@summarizeit/shared';
import {
  cancelJob,
  clearLlmConfig,
  deleteVideo,
  fetchJob,
  fetchVideos,
  importLocalVideo,
  importVideoUrl,
  saveLlmConfig,
  seedDemoVideos,
} from '../api/client';
import { LibraryView } from './LibraryView';
import { ModelConfigModal } from './ModelConfigModal';
import { TopBar } from './TopBar';

interface LibraryShellProps {
  initialVideos: VideoSummary[];
  initialConfig: LlmConfigPublic;
  focusImportOnMount?: boolean;
}

export function LibraryShell({
  initialVideos,
  initialConfig,
  focusImportOnMount = false,
}: LibraryShellProps) {
  const router = useRouter();
  const demoMode = Boolean(initialConfig.demoMode);
  const [videos, setVideos] = useState<VideoSummary[]>(initialVideos);
  const [llmConfig, setLlmConfig] = useState<LlmConfigPublic>(initialConfig);
  const [isSeedingDemo, setIsSeedingDemo] = useState(false);
  const [extractJob, setExtractJob] = useState<JobSnapshot | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importErrorCode, setImportErrorCode] = useState<JobErrorCode | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [lastUrlAttempt, setLastUrlAttempt] = useState('');
  const [inputFocusSignal, setInputFocusSignal] = useState(
    focusImportOnMount ? 1 : 0,
  );
  const [isModelModalOpen, setIsModelModalOpen] = useState(false);

  const pollRef = useRef<number | null>(null);

  const stopPoll = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (demoMode) {
      try {
        setVideos(
          initialVideos.map((v) => {
            const raw = window.localStorage.getItem(
              `summarizeit:demo-progress:${v.id}`,
            );
            const savedPos = raw ? Number(raw) : 0;
            return Number.isFinite(savedPos) && savedPos > 0
              ? { ...v, lastPositionSec: savedPos }
              : v;
          }),
        );
      } catch {
        setVideos(initialVideos);
      }
      return;
    }
    setVideos(initialVideos);
  }, [initialVideos, demoMode]);

  useEffect(() => {
    if (demoMode) return;
    void fetchVideos().then(setVideos).catch(() => {});
  }, [demoMode]);

  useEffect(() => {
    return () => stopPoll();
  }, [stopPoll]);

  const pollExtractionJob = useCallback(
    (initialJob: JobSnapshot) => {
      stopPoll();
      setExtractJob(initialJob);
      setImportError(null);
      setImportErrorCode(null);
      setNoticeMessage(null);

      pollRef.current = window.setInterval(() => {
        void (async () => {
          try {
            const latest = await fetchJob(initialJob.id);
            setExtractJob(latest);

            if (latest.status === 'completed' && latest.videoId) {
              stopPoll();
              setExtractJob(null);
              if (latest.alreadyExists) {
                setNoticeMessage('该视频已在历史记录中，正在打开…');
              }
              router.push(`/videos/${encodeURIComponent(latest.videoId)}`);
            } else if (latest.status === 'failed') {
              stopPoll();
              setExtractJob(null);
              setImportError(latest.error || '提取失败，请检查链接或视频文件');
              setImportErrorCode(latest.errorCode ?? 'GENERIC');
            } else if (latest.status === 'cancelled') {
              stopPoll();
              setExtractJob(null);
            }
          } catch (err) {
            stopPoll();
            setExtractJob(null);
            setImportError(err instanceof Error ? err.message : '轮询任务状态失败');
            setImportErrorCode('GENERIC');
          }
        })();
      }, 650);
    },
    [stopPoll, router],
  );

  const handleSubmitUrl = useCallback(
    async (url: string) => {
      setLastUrlAttempt(url);
      setImportError(null);
      setImportErrorCode(null);
      setNoticeMessage(null);
      try {
        const res = await importVideoUrl(url);
        if (res.alreadyExists) {
          setNoticeMessage(`该视频已在历史记录中，正在打开「${res.video.title}」…`);
          router.push(`/videos/${encodeURIComponent(res.video.id)}`);
          return;
        }
        pollExtractionJob(res.job);
      } catch (err) {
        setImportError(err instanceof Error ? err.message : '提交视频链接失败');
        setImportErrorCode('GENERIC');
      }
    },
    [pollExtractionJob, router],
  );

  const handleSubmitLocalFile = useCallback(
    async (videoFile: File, subtitleFile?: File | null) => {
      setImportError(null);
      setImportErrorCode(null);
      setNoticeMessage(null);
      try {
        const job = await importLocalVideo(videoFile, subtitleFile);
        pollExtractionJob(job);
      } catch (err) {
        setImportError(err instanceof Error ? err.message : '上传本地视频失败');
        setImportErrorCode('GENERIC');
      }
    },
    [pollExtractionJob],
  );

  const handleCancelExtract = useCallback(async () => {
    if (!extractJob) return;
    stopPoll();
    try {
      await cancelJob(extractJob.id);
    } finally {
      setExtractJob(null);
    }
  }, [extractJob, stopPoll]);

  const handleDeleteVideo = useCallback(async (id: string) => {
    await deleteVideo(id);
    setVideos((prev) => prev.filter((v) => v.id !== id));
    void fetchVideos().then(setVideos).catch(() => {});
  }, []);

  const handleSaveModelConfig = useCallback(async (input: LlmConfigInput) => {
    const saved = await saveLlmConfig(input);
    setLlmConfig(saved);
    setIsModelModalOpen(false);
  }, []);

  const handleClearModelConfig = useCallback(async () => {
    const cleared = await clearLlmConfig();
    setLlmConfig(cleared);
  }, []);

  const handleSeedDemo = useCallback(async () => {
    if (demoMode || isSeedingDemo) return;
    setIsSeedingDemo(true);
    setImportError(null);
    try {
      const seeded = await seedDemoVideos();
      setVideos(seeded);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '加载示例视频失败');
      setImportErrorCode('GENERIC');
    } finally {
      setIsSeedingDemo(false);
    }
  }, [demoMode, isSeedingDemo]);

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#1F1D1A]">
      <TopBar
        view="library"
        demoMode={demoMode}
        isLlmConfigured={llmConfig.isConfigured}
        hasProxy={Boolean(llmConfig.proxyUrl)}
        onOpenModelConfig={() => setIsModelModalOpen(true)}
      />

      <LibraryView
        videos={videos}
        demoMode={demoMode}
        isLoadingList={false}
        isSeedingDemo={isSeedingDemo}
        activeJob={extractJob}
        errorMessage={importError}
        errorCode={importErrorCode}
        asrReady={Boolean(llmConfig.asrStatus?.ready)}
        noticeMessage={noticeMessage}
        inputFocusSignal={inputFocusSignal}
        onDeleteVideo={(id) => void handleDeleteVideo(id)}
        onSubmitUrl={(url) => void handleSubmitUrl(url)}
        onSubmitLocalFile={(v, s) => void handleSubmitLocalFile(v, s)}
        onCancelJob={() => void handleCancelExtract()}
        onRetryError={() => {
          if (lastUrlAttempt) {
            void handleSubmitUrl(lastUrlAttempt);
          } else {
            setInputFocusSignal((s) => s + 1);
          }
        }}
        onDismissError={() => {
          setImportError(null);
          setImportErrorCode(null);
        }}
        onDismissNotice={() => setNoticeMessage(null)}
        onOpenSettings={() => setIsModelModalOpen(true)}
        onSeedDemo={() => void handleSeedDemo()}
      />

      {!demoMode && (
        <ModelConfigModal
          open={isModelModalOpen}
          config={llmConfig}
          onClose={() => setIsModelModalOpen(false)}
          onSave={handleSaveModelConfig}
          onClear={handleClearModelConfig}
          onConfigUpdated={setLlmConfig}
        />
      )}
    </div>
  );
}
