import type { ClipRange } from './clip.ts';
import type { QualityChoice } from './options.ts';
import type { Screen } from './ui/screen.ts';
import type { Thumb } from './ui/thumb.ts';
import type { AudioFormat, DownloadStage, Kind, SearchEntry, VideoInfo } from './ytdlp.ts';

export type Phase =
  | 'home'
  | 'loading'
  | 'search'
  | 'results'
  | 'kind'
  | 'quality'
  | 'confirm'
  | 'download'
  | 'done'
  | 'error'
  | 'queue';

export type CookieSource = 'safari' | 'chrome' | 'firefox' | 'edge' | 'brave';
export type SubMode = 'off' | 'de' | 'en' | 'de+en';

/** Preferences that survive restarts. */
export interface Settings {
  cookies: CookieSource | null;
  subs: SubMode;
  sponsorblock: boolean;
  splitChapters: boolean;
  animations: boolean;
  theme: string;
}

/** A download that waits for the current one to finish. */
export interface QueueItem {
  url: string;
  title: string;
  kind: Kind;
  height?: number;
  kbps?: number;
  audioFormat?: AudioFormat;
  clip?: ClipRange;
  playlist: boolean;
  playlistItems?: string;
  id?: string;
  bytes?: number;
  label?: string;
  note?: string;
}

export interface Deps {
  ytdlp?: string;
  ffmpeg?: string;
}

export interface Toast {
  text: string;
  color: number;
  /** When it appeared, used for the pop-in animation. */
  at: number;
  until: number;
}

export interface SearchState {
  query: string;
  entries: SearchEntry[];
  index: number;
}

export interface ClipDraft {
  start: string;
  startCaret: number;
  end: string;
  endCaret: number;
  /** Which field the keyboard edits, or null when not editing. */
  field: 'start' | 'end' | null;
  /** Prefilled, so the first keystroke replaces the whole field. */
  fresh: boolean;
}

export interface DownloadView {
  /** Smoothed overall progress, 0..100. */
  percent: number;
  target: number;
  filePercent: number;
  speed?: string;
  eta?: string;
  downloaded?: string;
  total?: string;
  stage: DownloadStage;
  stageDetail?: string;
  part: number;
  parts: number;
  item?: { index: number; count: number };
  startedAt: number;
  files: string[];
  cancelAsk: boolean;
  /** Bytes per second measured from the progress stream. */
  rateBps?: number;
  /** Recent rate samples for the sparkline. */
  rateHistory: number[];
  etaSeconds?: number;
  bytesDone?: number;
  bytesTotal?: number;
}

export interface DoneView {
  files: string[];
  dir: string;
  seconds: number;
  at: number;
  skipped?: boolean;
  thumb?: Thumb | null;
}

export interface ErrorView {
  title: string;
  detail?: string;
  hint?: string;
  needsCookies?: boolean;
  retryable: boolean;
}

export interface AppState {
  phase: Phase;
  /** Timestamp of the last phase change, drives the screen transition. */
  phaseAt: number;
  /** When the app started, drives the boot animation. */
  bootAt: number;
  bootDone: boolean;
  t: number;
  frame: number;
  url: string;
  caret: number;
  inputError?: string;
  search: SearchState | null;
  info: VideoInfo | null;
  kindIndex: number;
  kind: Kind;
  qualities: QualityChoice[];
  qualityIndex: number;
  outDir: string;
  dirCaret: number;
  editingDir: boolean;
  playlist: boolean;
  clip: ClipRange | null;
  clipDraft: ClipDraft;
  clipError?: string;
  freeBytes?: number;
  download: DownloadView | null;
  done: DoneView | null;
  error: ErrorView | null;
  toast: Toast | null;
  deps: Deps;
  settings: Settings;
  /** Downloads waiting for their turn. */
  queue: QueueItem[];
  /** Selected row in the queue screen. */
  queueIndex: number;
  /** Where the queue screen was opened from. */
  queueReturn?: Phase;
  /** Batch mode continues through the queue without asking. */
  autoQueue: boolean;
  /** Video ids that are already on disk. */
  archive: string[];
  /** A YouTube link found in the clipboard at startup. */
  clipboardUrl?: string;
  /** How many search results were requested so far. */
  searchCount: number;
  /** Playlist item selection for the next download ("1-3,7"). */
  playlistItems?: string;
  /** The playlist item field is being edited. */
  editingItems: boolean;
  history: string[];
  historyIndex: number;
}

export interface ViewCtx {
  scr: Screen;
  state: AppState;
  t: number;
}
