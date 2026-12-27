export type VideoSourceType = 'youtube' | 'bilibili' | 'local' | 'url' | 'podcast';

export type TranscriptLangMode = 'original' | 'bilingual' | 'zh';

export type TimestampSource = 'exact' | 'estimated';

export type CoverTone = 'ochre' | 'sage' | 'slate' | 'plum';

export type ExportFormat = 'markdown' | 'srt' | 'text';

export type ChapterSource = 'native' | 'ai';

export interface VideoChapter {
  startSec: number;
  endSec: number;
  title: string;
}

export interface AiSummaryHighlight {
  startSec: number;
  title: string;
  detail: string;
}

export interface AiChapterSummary {
  startSec: number;
  endSec: number;
  title: string;
  summary: string;
}

export interface VideoAiSummary {
  tldr: string;
  overview: string;
  highlights: AiSummaryHighlight[];
  takeaways: string[];
  keywords?: string[];
  chapterDigests: AiChapterSummary[];
  chaptersSource: ChapterSource;
  model: string;
  generatedAt: string;
}

export interface SummarizeVideoRequest {
  force?: boolean;
  regenerateChapters?: boolean;
}

export interface TranscriptCue {
  startSec: number;
  endSec: number;
  text: string;
}

export interface TranscriptSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  translatedText?: string;
  cues?: TranscriptCue[];
}

export interface VideoSummary {
  id: string;
  title: string;
  channel?: string;
  thumbnailUrl?: string;
  chapters?: VideoChapter[];
  chaptersSource?: ChapterSource;
  sourceType: VideoSourceType;
  sourceLabel: string;
  sourceUrl?: string;
  youtubeVideoId?: string;
  bilibiliBvid?: string;
  bilibiliPage?: number;
  mediaUrl?: string;
  language: 'zh' | 'en' | 'other';
  isTranslated: boolean;
  translatedCount?: number;
  isSummarized?: boolean;
  timestampSource: TimestampSource;
  durationSec: number;
  lastPositionSec: number;
  segmentCount: number;
  createdAt: string;
  updatedAt: string;
  coverTone: CoverTone;
}

export interface VideoDetail extends VideoSummary {
  segments: TranscriptSegment[];
  nativeChapters?: VideoChapter[];
  aiSummary?: VideoAiSummary;
}

export type LlmPreset = 'deepseek' | 'openai' | 'openrouter' | 'ollama' | 'custom';

export interface AsrModelInfo {
  name: string;
  path: string;
  sizeMb: number;
}

export type AsrModelCatalogId = 'small' | 'large-v3-turbo-q5_0' | 'large-v3-turbo';

export interface AsrModelCatalogItem {
  id: AsrModelCatalogId;
  name: string;
  fileName: string;
  sizeMb: number;
  recommended?: boolean;
  installed: boolean;
  installedPath?: string;
}

export interface LocalAsrStatus {
  ready: boolean;
  binaryFound: boolean;
  binaryPath: string;
  ffmpegFound: boolean;
  ytDlpFound: boolean;
  modelsDir: string;
  modelFound: boolean;
  modelPath: string;
  modelName: string;
  availableModels: AsrModelInfo[];
  recommendedModels: AsrModelCatalogItem[];
}

export interface LlmConfigInput {
  preset?: LlmPreset;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  proxyUrl?: string;
  asrModelPath?: string;
}

export interface LlmConfigPublic {
  isConfigured: boolean;
  source: 'file' | 'env' | 'none';
  preset: LlmPreset;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  proxyUrl: string;
  proxySource: 'file' | 'env' | 'none';
  asrModelPath?: string;
  asrStatus?: LocalAsrStatus;
  demoMode?: boolean;
}

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export type JobKind = 'extract' | 'translate' | 'summarize' | 'model-download';

export type JobErrorCode =
  | 'UNSUPPORTED_URL'
  | 'ASR_NOT_READY'
  | 'NETWORK_ERROR'
  | 'GENERIC';

export interface JobSnapshot {
  id: string;
  kind: JobKind;
  status: JobStatus;
  stageIndex: number;
  stageLabel: string;
  progress: number;
  targetLabel: string;
  videoId?: string;
  alreadyExists?: boolean;
  translatedCount?: number;
  totalCount?: number;
  downloadedMb?: number;
  totalMb?: number;
  error?: string;
  errorCode?: JobErrorCode;
}
