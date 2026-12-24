import { useCallback, useEffect, useRef, useState } from 'react';
import { LibraryView } from './components/LibraryView';
import { ModelConfigModal } from './components/ModelConfigModal';
import { ReaderView } from './components/ReaderView';
import { TopBar } from './components/TopBar';
import {
  createMockImportedVideo,
  INITIAL_MOCK_VIDEOS,
  MOCK_EN_TO_ZH_TRANSLATIONS,
} from './data/mockVideos';
import type {
  DemoStateMode,
  LlmConfig,
  TranscriptLangMode,
  VideoRecord,
} from './types';

const DEFAULT_DEMO_LLM_CONFIG: LlmConfig = {
  preset: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: 'sk-demo-preview-key',
  model: 'deepseek-chat',
};

export function App() {
  const [view, setView] = useState<'library' | 'reader'>('library');
  const [videos, setVideos] = useState<VideoRecord[]>(INITIAL_MOCK_VIDEOS);
  const [activeVideoId, setActiveVideoId] = useState<string>(INITIAL_MOCK_VIDEOS[0].id);

  const [demoState, setDemoState] = useState<DemoStateMode>('ready');
  const [loadingStage, setLoadingStage] = useState(1);
  const [loadingTargetLabel, setLoadingTargetLabel] = useState('');
  const [errorMessage, setErrorMessage] = useState(
    '无法提取该视频字幕：链接无法识别、来源受限或该视频未提供可用字幕',
  );
  const [inputFocusSignal, setInputFocusSignal] = useState(0);

  // LLM config & simulated subtitle translation state
  const [llmConfig, setLlmConfig] = useState<LlmConfig | null>(DEFAULT_DEMO_LLM_CONFIG);
  const [isModelModalOpen, setIsModelModalOpen] = useState(false);
  const [modelPromptReason, setModelPromptReason] = useState<string | null>(null);
  const [pendingLangMode, setPendingLangMode] = useState<TranscriptLangMode | null>(null);

  const [langMode, setLangMode] = useState<TranscriptLangMode>('original');
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationProgress, setTranslationProgress] = useState(0);

  const pendingTimersRef = useRef<number[]>([]);
  const translateTimersRef = useRef<number[]>([]);

  const clearPendingTimers = useCallback(() => {
    pendingTimersRef.current.forEach((id) => window.clearTimeout(id));
    pendingTimersRef.current = [];
  }, []);

  const clearTranslateTimers = useCallback(() => {
    translateTimersRef.current.forEach((id) => window.clearTimeout(id));
    translateTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearPendingTimers();
      clearTranslateTimers();
    };
  }, [clearPendingTimers, clearTranslateTimers]);

  const activeVideo =
    videos.find((v) => v.id === activeVideoId) ?? videos[0] ?? INITIAL_MOCK_VIDEOS[0];

  const runSimulatedTranslation = useCallback(
    (targetVideoId: string, desiredMode: TranscriptLangMode) => {
      clearTranslateTimers();
      setIsTranslating(true);
      setTranslationProgress(20);

      const t1 = window.setTimeout(() => setTranslationProgress(55), 420);
      const t2 = window.setTimeout(() => setTranslationProgress(85), 880);
      const t3 = window.setTimeout(() => {
        setVideos((prev) =>
          prev.map((v) => {
            if (v.id !== targetVideoId) return v;
            return {
              ...v,
              isTranslated: true,
              segments: v.segments.map((seg, idx) => ({
                ...seg,
                translatedText:
                  seg.translatedText ??
                  MOCK_EN_TO_ZH_TRANSLATIONS[seg.id] ??
                  `[模拟译文 ${idx + 1}] ${seg.text}`,
              })),
            };
          }),
        );
        setTranslationProgress(100);
        setIsTranslating(false);
        setLangMode(desiredMode);
      }, 1350);

      translateTimersRef.current = [t1, t2, t3];
    },
    [clearTranslateTimers],
  );

  const handleChangeLangMode = useCallback(
    (nextMode: TranscriptLangMode) => {
      if (nextMode === 'original') {
        setLangMode('original');
        return;
      }

      if (activeVideo.isTranslated) {
        setLangMode(nextMode);
        return;
      }

      if (!llmConfig) {
        setPendingLangMode(nextMode);
        setModelPromptReason('请先配置 OpenAI 兼容模型以启用字幕翻译');
        setIsModelModalOpen(true);
        return;
      }

      runSimulatedTranslation(activeVideo.id, nextMode);
    },
    [activeVideo.id, activeVideo.isTranslated, llmConfig, runSimulatedTranslation],
  );

  const startSimulatedImport = useCallback(
    (label: string, isLocal: boolean) => {
      clearPendingTimers();
      setView('library');
      setDemoState('loading');
      setLoadingTargetLabel(label);
      setLoadingStage(0);

      const t1 = window.setTimeout(() => setLoadingStage(1), 650);
      const t2 = window.setTimeout(() => setLoadingStage(2), 1450);
      const t3 = window.setTimeout(() => {
        const created = createMockImportedVideo(label, isLocal);
        setVideos((prev) => [created, ...prev]);
        setActiveVideoId(created.id);
        setLangMode('original');
        setDemoState('ready');
        setView('reader');
      }, 2200);

      pendingTimersRef.current = [t1, t2, t3];
    },
    [clearPendingTimers],
  );

  const handleChangeDemoState = useCallback(
    (mode: DemoStateMode) => {
      clearPendingTimers();
      setDemoState(mode);

      if (mode === 'loading') {
        setView('library');
        setLoadingTargetLabel('https://www.youtube.com/watch?v=demo-architecture');
        setLoadingStage(1);
        return;
      }

      if (mode === 'empty' || mode === 'error') {
        setView('library');
        if (mode === 'error') {
          setErrorMessage(
            '无法提取该视频字幕：链接无法识别、来源受限或该视频未提供可用字幕',
          );
        }
        return;
      }

      if (mode === 'ready' && videos.length === 0) {
        setVideos(INITIAL_MOCK_VIDEOS);
        setActiveVideoId(INITIAL_MOCK_VIDEOS[0].id);
      }
    },
    [clearPendingTimers, videos.length],
  );

  const handleSelectVideo = useCallback((id: string) => {
    clearTranslateTimers();
    setIsTranslating(false);
    setTranslationProgress(0);
    setLangMode('original');
    setActiveVideoId(id);
    setDemoState('ready');
    setView('reader');
  }, [clearTranslateTimers]);

  const handleDeleteVideo = useCallback(
    (id: string) => {
      setVideos((prev) => {
        const next = prev.filter((v) => v.id !== id);
        if (activeVideoId === id && next[0]) {
          setActiveVideoId(next[0].id);
        }
        return next;
      });
    },
    [activeVideoId],
  );

  const handleUpdatePosition = useCallback((videoId: string, positionSec: number) => {
    setVideos((prev) =>
      prev.map((v) =>
        v.id === videoId
          ? { ...v, lastPositionSec: Math.round(positionSec) }
          : v,
      ),
    );
  }, []);

  const handleCancelLoading = useCallback(() => {
    clearPendingTimers();
    setDemoState('ready');
  }, [clearPendingTimers]);

  const handleRetryError = useCallback(() => {
    startSimulatedImport(
      loadingTargetLabel || 'https://www.youtube.com/watch?v=demo-architecture',
      false,
    );
  }, [loadingTargetLabel, startSimulatedImport]);

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#1F1D1A]">
      <TopBar
        view={view}
        activeTitle={activeVideo?.title}
        demoState={demoState}
        isLlmConfigured={Boolean(llmConfig)}
        onChangeDemoState={handleChangeDemoState}
        onBackToLibrary={() => {
          setView('library');
          if (demoState === 'empty' && videos.length > 0) {
            setDemoState('ready');
          }
        }}
        onQuickImport={() => {
          setView('library');
          setDemoState('ready');
          setInputFocusSignal((s) => s + 1);
        }}
        onOpenModelConfig={() => {
          setModelPromptReason(null);
          setPendingLangMode(null);
          setIsModelModalOpen(true);
        }}
      />

      {view === 'library' ? (
        <LibraryView
          videos={videos}
          demoState={demoState}
          loadingStage={loadingStage}
          loadingTargetLabel={loadingTargetLabel}
          errorMessage={errorMessage}
          inputFocusSignal={inputFocusSignal}
          onSelectVideo={handleSelectVideo}
          onDeleteVideo={handleDeleteVideo}
          onSubmitUrl={(url) => startSimulatedImport(url, false)}
          onSubmitLocalFile={(name) => startSimulatedImport(name, true)}
          onCancelLoading={handleCancelLoading}
          onRetryError={handleRetryError}
          onDismissError={() => setDemoState('ready')}
        />
      ) : (
        activeVideo && (
          <ReaderView
            video={activeVideo}
            langMode={langMode}
            isTranslating={isTranslating}
            translationProgress={translationProgress}
            onChangeLangMode={handleChangeLangMode}
            onUpdatePosition={handleUpdatePosition}
          />
        )
      )}

      <ModelConfigModal
        open={isModelModalOpen}
        config={llmConfig}
        promptReason={modelPromptReason}
        onClose={() => {
          setIsModelModalOpen(false);
          setModelPromptReason(null);
          setPendingLangMode(null);
        }}
        onSave={(saved) => {
          setLlmConfig(saved);
          setIsModelModalOpen(false);
          setModelPromptReason(null);
          if (pendingLangMode && view === 'reader') {
            const targetMode = pendingLangMode;
            setPendingLangMode(null);
            runSimulatedTranslation(activeVideo.id, targetMode);
          }
        }}
        onClear={() => {
          setLlmConfig(null);
          setPendingLangMode(null);
        }}
      />
    </div>
  );
}

export default App;
