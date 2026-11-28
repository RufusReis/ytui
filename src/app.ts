import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, statfsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { buildClip, fmtTime, parseTime } from './clip.ts';
import {
  COOKIE_SOURCES,
  SUB_MODES,
  loadConfig,
  rememberDir,
  rememberDownload,
  rememberSearch,
  saveSettings,
  type Config,
} from './config.ts';
import { explainError } from './errors.ts';
import { applyEdit } from './edit.ts';
import { KINDS, buildQualities, type QualityChoice } from './options.ts';
import type { AppState, CookieSource, Deps, DownloadView, QueueItem, Settings, Toast } from './state.ts';
import { FrameWriter } from './tui/frame.ts';
import { Terminal, isChar, type Key } from './tui/terminal.ts';
import { fmtBytes, parseSize } from './ui/format.ts';
import { Screen } from './ui/screen.ts';
import { C } from './ui/theme.ts';
import { SEARCH_THUMB_H, SEARCH_THUMB_W, loadThumb, thumbOf } from './ui/thumb.ts';
import { BOOT_MS, drawApp } from './views.ts';
import {
  download,
  probe,
  search,
  type DownloadHandle,
  type DownloadResult,
  type Kind,
  type ProbeHandle,
  type ProgressSnapshot,
  type SearchEntry,
  type SearchHandle,
} from './ytdlp.ts';

export interface AppOptions {
  url?: string;
  dir: string;
  deps: Deps;
  initialKind?: Kind;
  /** CLI overrides for the stored preferences. */
  settings?: Partial<Settings>;
  /** Links from --batch, queued right away. */
  batch?: string[];
}

const isSpace = (key: Key): boolean => key.name === 'char' && (key.ch ?? '') === ' ';

/** First http(s) link inside a pasted blob. */
function firstLink(text: string): string | undefined {
  return /https?:\/\/[^\s"'<>]+/.exec(text)?.[0];
}

/** Whatever link the clipboard holds when ytui starts (macOS only). */
function readClipboardUrl(): string | undefined {
  if (process.platform !== 'darwin') return undefined;
  try {
    const out = spawnSync('pbpaste', [], { encoding: 'utf8', timeout: 900 }).stdout ?? '';
    const link = firstLink(out);
    return link && normalizeUrl(link) ? link : undefined;
  } catch {
    return undefined;
  }
}

const FRAME_MS = 1000 / 30;
const THUMB_W = 36;

export function normalizeUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return `https://www.youtube.com/watch?v=${text}`;
  if (/^https?:\/\/\S+$/i.test(text)) return text;
  if (/^(www\.)?(youtube\.com|youtu\.be|m\.youtube\.com)\/\S+$/i.test(text)) return `https://${text}`;
  return null;
}

export function expandPath(path: string): string {
  let value = path.trim();
  if (!value) return homedir();
  if (value === '~') return homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) value = homedir() + value.slice(1);
  return resolve(value);
}

function freeBytesOf(dir: string): number | undefined {
  try {
    const stats = statfsSync(dir);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return undefined;
  }
}

function emptyClipDraft(): AppState['clipDraft'] {
  return { start: '', startCaret: 0, end: '', endCaret: 0, field: null, fresh: false };
}

export class App {
  private state: AppState;
  private term = new Terminal();
  private writer = new FrameWriter();
  private scr: Screen | null = null;
  private frameTimer: ReturnType<typeof setInterval> | null = null;
  private probeHandle: ProbeHandle | null = null;
  private searchHandle: SearchHandle | null = null;
  private dlHandle: DownloadHandle | null = null;
  private config: Config = loadConfig();
  private preferredKind: number;
  private rateRef: { bytes: number; at: number } | null = null;
  private alive = false;
  private cancelling = false;
  private startedAt = Date.now();
  private lastPhase: AppState['phase'] = 'home';
  private thumbKey = '';
  private currentItem: QueueItem | null = null;
  private opts: AppOptions;

  constructor(opts: AppOptions) {
    this.opts = opts;
    const url = opts.url ?? '';
    const kindIndex = Math.max(0, KINDS.indexOf(opts.initialKind ?? 'video'));
    this.preferredKind = kindIndex;
    const settings: Settings = { ...this.config.settings, ...opts.settings };
    this.state = {
      phase: 'home',
      phaseAt: Date.now(),
      bootAt: Date.now(),
      bootDone: false,
      t: 0,
      frame: 0,
      url,
      caret: url.length,
      search: null,
      info: null,
      kindIndex,
      kind: KINDS[kindIndex]!,
      qualities: [],
      qualityIndex: 0,
      outDir: opts.dir,
      dirCaret: opts.dir.length,
      editingDir: false,
      playlist: false,
      clip: null,
      clipDraft: emptyClipDraft(),
      freeBytes: freeBytesOf(opts.dir),
      download: null,
      done: null,
      error: null,
      toast: null,
      deps: opts.deps,
      settings,
      queue: [],
      queueIndex: 0,
      autoQueue: false,
      archive: this.config.archive,
      searchCount: 15,
      history: this.config.searchHistory,
      historyIndex: -1,
      editingItems: false,
    };

    if (opts.batch?.length) {
      this.state.queue = opts.batch.map((link) => ({
        url: link,
        title: link,
        kind: KINDS[kindIndex]!,
        playlist: false,
      }));
      this.state.autoQueue = true;
    }
  }

  start(): void {
    this.alive = true;
    this.term.enter();
    this.term.onKey((key) => this.onKey(key));
    this.term.onResize(() => this.writer.reset());

    process.on('exit', this.cleanup);
    process.on('SIGTERM', this.onSignal);
    process.on('SIGINT', this.onSignal);
    process.on('uncaughtException', this.onFatal);

    if (!this.state.settings.animations) this.state.bootDone = true;
    this.state.clipboardUrl = readClipboardUrl();

    this.frameTimer = setInterval(() => this.tick(), FRAME_MS);
    this.render();

    if (this.state.autoQueue && this.state.queue.length) this.startFromQueue();
    else if (this.state.url.trim()) this.startProbe();
  }

  private tick(): void {
    if (!this.alive) return;
    const s = this.state;
    if (!s.bootDone && Date.now() - s.bootAt >= BOOT_MS) {
      // Hand over from the intro with a normal screen fade instead of a cut.
      s.bootDone = true;
      s.phaseAt = Date.now();
    }
    if (s.phase !== this.lastPhase) {
      this.lastPhase = s.phase;
      s.phaseAt = Date.now();
    }
    if (s.phase === 'results') this.prefetchSearchThumb();
    s.frame++;
    // Frozen time switches every pulse and sweep off without touching the views.
    s.t = s.settings.animations ? (Date.now() - this.startedAt) / 1000 : 0;

    const d = s.download;
    if (d) {
      d.percent += (d.target - d.percent) * 0.22;
      if (Math.abs(d.target - d.percent) < 0.05) d.percent = d.target;
    }

    if (s.toast && Date.now() > s.toast.until) s.toast = null;
    this.render();
  }

  private render(): void {
    const cols = this.term.cols;
    const rows = this.term.rows;
    if (!this.scr || this.scr.cols !== cols || this.scr.rows !== rows) {
      this.scr = new Screen(cols, rows, C.text, C.bg);
      this.writer.reset();
    }
    drawApp({ scr: this.scr, state: this.state, t: this.state.t });
    this.writer.draw(this.scr.lines());
  }

  private onKey(key: Key): void {
    const s = this.state;
    if (key.name === 'ctrl-c') {
      this.quit();
      return;
    }
    if (key.name === 'ctrl-l') {
      this.writer.reset();
      this.render();
      return;
    }
    if (!s.bootDone) {
      // Any key skips the intro; the key itself is swallowed.
      s.bootDone = true;
      s.phaseAt = Date.now();
      this.render();
      return;
    }
    if (s.toast) s.toast = null;

    // "w" opens the queue everywhere; in the home field only while it is empty.
    if (isChar(key, 'w') && s.phase !== 'queue' && !this.editingSomething()) {
      if (s.phase !== 'home' || !s.url.trim()) {
        this.openQueue();
        return;
      }
    }

    if (s.phase === 'download') {
      this.keysDownload(key);
      return;
    }

    switch (s.phase) {
      case 'home':
        this.keysHome(key);
        return;
      case 'loading':
        if (key.name === 'esc') {
          this.probeHandle?.cancel();
          this.probeHandle = null;
          s.phase = 'home';
        } else if (isChar(key, 'q')) {
          this.quit();
        }
        return;
      case 'search':
        if (key.name === 'esc') {
          this.searchHandle?.cancel();
          this.searchHandle = null;
          s.search = null;
          s.phase = 'home';
        } else if (isChar(key, 'q')) {
          this.quit();
        }
        return;
      case 'results':
        this.keysResults(key);
        return;
      case 'kind':
        this.keysKind(key);
        return;
      case 'quality':
        this.keysQuality(key);
        return;
      case 'confirm':
        this.keysConfirm(key);
        return;
      case 'done':
        this.keysDone(key);
        return;
      case 'error':
        this.keysError(key);
        return;
      case 'queue':
        this.keysQueue(key);
        return;
    }
  }

  private editingSomething(): boolean {
    const s = this.state;
    return s.editingDir || s.editingItems || s.clipDraft.field !== null;
  }

  private openQueue(): void {
    const s = this.state;
    s.queueReturn = s.phase === 'queue' ? s.queueReturn : s.phase;
    s.queueIndex = Math.max(0, Math.min(s.queueIndex, s.queue.length - 1));
    s.phase = 'queue';
  }

  private closeQueue(): void {
    const s = this.state;
    s.phase = s.queueReturn ?? 'home';
    s.queueReturn = undefined;
  }

  private keysQueue(key: Key): void {
    const s = this.state;
    const last = Math.max(0, s.queue.length - 1);

    if (key.name === 'esc' || isChar(key, 'w')) {
      this.closeQueue();
      return;
    }
    if (key.name === 'up') {
      if (s.queue.length) s.queueIndex = s.queueIndex <= 0 ? last : s.queueIndex - 1;
      return;
    }
    if (key.name === 'down') {
      if (s.queue.length) s.queueIndex = s.queueIndex >= last ? 0 : s.queueIndex + 1;
      return;
    }
    if (key.name === 'home') {
      s.queueIndex = 0;
      return;
    }
    if (key.name === 'end') {
      s.queueIndex = last;
      return;
    }
    if (isChar(key, 'x')) {
      if (!s.queue.length) return;
      const [removed] = s.queue.splice(s.queueIndex, 1);
      s.queueIndex = Math.max(0, Math.min(s.queueIndex, s.queue.length - 1));
      this.toast(removed ? `Entfernt: ${removed.title}` : 'Entfernt', C.amber);
      return;
    }
    if (key.name === 'enter') {
      if (!s.queue.length) {
        this.toast('Die Warteschlange ist leer', C.faint);
        return;
      }
      // Start with the highlighted entry, then work through the rest.
      const [first] = s.queue.splice(s.queueIndex, 1);
      if (first) s.queue.unshift(first);
      s.queueIndex = 0;
      s.autoQueue = true;
      if (this.dlHandle) {
        this.toast('Startet, sobald der laufende Download fertig ist', C.blue);
        return;
      }
      s.phase = s.queueReturn ?? 'home';
      s.queueReturn = undefined;
      this.startFromQueue();
      return;
    }
    if (isChar(key, 'q')) this.quit();
  }

  private keysHome(key: Key): void {
    const s = this.state;
    if (key.name === 'enter') {
      this.submitInput();
      return;
    }
    if (key.name === 'esc') {
      if (s.url) {
        s.url = '';
        s.caret = 0;
        s.inputError = undefined;
      } else {
        this.quit();
      }
      return;
    }
    if (key.name === 'up' || key.name === 'down') {
      if (!s.history.length) return;
      const step = key.name === 'up' ? 1 : -1;
      const next = s.historyIndex < 0 ? (key.name === 'up' ? 0 : -1) : s.historyIndex + step;
      s.historyIndex = Math.max(-1, Math.min(s.history.length - 1, next));
      const value = s.historyIndex >= 0 ? s.history[s.historyIndex]! : '';
      s.url = value;
      s.caret = value.length;
      s.inputError = undefined;
      return;
    }
    if (key.name === 'ctrl-v') {
      const text = s.clipboardUrl ?? readClipboardUrl();
      if (text) this.insertInput(text);
      else this.toast('Zwischenablage enthält keinen Link', C.faint);
      return;
    }
    if (key.name === 'paste' && key.text) {
      this.insertInput(firstLink(key.text) ?? key.text.replace(/\s+/g, ' ').trim());
      return;
    }

    // "q" is a normal character here; the field is free text.
    const buf = { text: s.url, caret: s.caret };
    if (applyEdit(buf, key)) {
      s.url = buf.text;
      s.caret = buf.caret;
      s.inputError = undefined;
    }
  }

  private insertInput(text: string): void {
    const s = this.state;
    const clean = text.trim();
    if (!clean) return;
    s.url = s.url.slice(0, s.caret) + clean + s.url.slice(s.caret);
    s.caret += clean.length;
    s.inputError = undefined;
    s.historyIndex = -1;
  }

  private submitInput(): void {
    const s = this.state;
    const raw = s.url.trim();
    const url = normalizeUrl(raw);
    if (url) {
      s.url = url;
      s.caret = url.length;
      s.inputError = undefined;
      this.startProbe();
      return;
    }
    if (raw.length >= 2) {
      s.inputError = undefined;
      s.searchCount = 15;
      this.startSearch(raw);
      return;
    }
    s.inputError = 'Link einfügen oder Suchbegriff eingeben';
  }

  private startSearch(query: string, append = false): void {
    const s = this.state;
    const index = append ? (s.search?.index ?? 0) : 0;
    if (append) {
      // Keep the current list visible while the bigger one is fetched.
      this.toast('Weitere Treffer werden geladen', C.sky);
    } else {
      s.phase = 'search';
      s.search = { query, entries: [], index: 0 };
    }
    s.error = null;

    this.searchHandle = search(query, { count: s.searchCount, cookies: s.settings.cookies }, (err, entries) => {
      this.searchHandle = null;
      if (!this.alive) return;
      if (err) {
        if (append) {
          this.toast(`Weitere Treffer fehlgeschlagen: ${err.message}`, C.red);
          return;
        }
        s.search = null;
        s.error = { title: 'Suche fehlgeschlagen', detail: err.message, ...explainError(err.message) };
        s.phase = 'error';
        return;
      }
      if (!entries || entries.length === 0) {
        if (append) {
          this.toast('Keine weiteren Treffer', C.faint);
          return;
        }
        s.search = null;
        s.error = {
          title: 'Keine Treffer',
          detail: `Für „${query}" hat YouTube nichts gefunden.`,
          retryable: false,
        };
        s.phase = 'error';
        return;
      }
      s.search = { query, entries, index: Math.min(index, entries.length - 1) };
      s.phase = 'results';
      if (!append) {
        this.config = rememberSearch(query);
        s.history = this.config.searchHistory;
        s.historyIndex = -1;
      }
    });
  }

  /** Warm the preview of the highlighted result plus its neighbours. */
  private prefetchSearchThumb(): void {
    const list = this.state.search;
    if (!list) return;
    const current = list.entries[list.index];
    const key = current?.thumbUrl ?? '';
    if (key === this.thumbKey) return;
    this.thumbKey = key;
    for (const offset of [-1, 0, 1]) {
      const entry = list.entries[list.index + offset];
      if (entry?.thumbUrl) void loadThumb(entry.thumbUrl, SEARCH_THUMB_W, SEARCH_THUMB_H);
    }
  }

  private keysResults(key: Key): void {
    const s = this.state;
    const list = s.search;
    if (!list) {
      s.phase = 'home';
      return;
    }
    const last = list.entries.length - 1;

    if (key.name === 'up') {
      list.index = list.index <= 0 ? last : list.index - 1;
      return;
    }
    if (key.name === 'down') {
      list.index = list.index >= last ? 0 : list.index + 1;
      return;
    }
    if (key.name === 'pageup') {
      list.index = Math.max(0, list.index - 5);
      return;
    }
    if (key.name === 'pagedown') {
      list.index = Math.min(last, list.index + 5);
      return;
    }
    if (key.name === 'home') {
      list.index = 0;
      return;
    }
    if (key.name === 'end') {
      list.index = last;
      return;
    }
    if (isSpace(key)) {
      const entry = list.entries[list.index];
      if (!entry) return;
      this.enqueue({
        url: entry.url,
        title: entry.title,
        kind: s.deps.ffmpeg ? KINDS[this.preferredKind]! : 'videoOnly',
        playlist: false,
        id: entry.id,
      });
      return;
    }
    if (isChar(key, 'm')) {
      this.loadMore();
      return;
    }
    if (key.name === 'enter' || key.name === 'right') {
      const entry = list.entries[list.index];
      if (!entry) return;
      s.url = entry.url;
      s.caret = s.url.length;
      this.startProbe();
      return;
    }
    if (key.name === 'esc' || key.name === 'left') {
      s.search = null;
      s.phase = 'home';
      return;
    }
    if (isChar(key, 'q')) this.quit();
  }

  private startProbe(): void {
    const s = this.state;
    const url = normalizeUrl(s.url);
    if (!url) {
      s.inputError = 'Das sieht nicht nach einem Link aus';
      return;
    }
    s.url = url;
    s.phase = 'loading';
    s.info = null;
    s.error = null;
    s.download = null;
    s.done = null;
    s.clip = null;
    s.clipDraft = emptyClipDraft();

    this.probeHandle = probe(url, (err, info) => {
      this.probeHandle = null;
      if (!this.alive) return;
      if (err || !info) {
        s.error = {
          title: 'Video konnte nicht geladen werden',
          detail: err?.message ?? 'Keine Informationen erhalten.',
          ...explainError(err?.message),
        };
        s.phase = 'error';
        return;
      }
      s.info = info;
      s.playlist = Boolean(info.playlist);
      s.kindIndex = s.deps.ffmpeg ? this.preferredKind : 1;
      s.kind = KINDS[s.kindIndex]!;
      s.qualities = buildQualities(info, s.kind);
      s.qualityIndex = 0;
      s.phase = 'kind';
    }, { cookies: s.settings.cookies });
  }

  private keysKind(key: Key): void {
    const s = this.state;
    // The kind picker is a row of cards, so left/right is the natural axis;
    // up/down stays as an alias for people used to the old list.
    if (key.name === 'up' || key.name === 'down' || key.name === 'left' || key.name === 'right') {
      const step = key.name === 'up' || key.name === 'left' ? -1 : 1;
      s.kindIndex = (s.kindIndex + step + KINDS.length) % KINDS.length;
      s.kind = KINDS[s.kindIndex]!;
      return;
    }
    if (isSpace(key)) {
      const qualities = s.info ? buildQualities(s.info, s.kind) : [];
      const item = this.queueItemForCurrent(qualities[0]);
      if (item) this.enqueue(item);
      return;
    }
    if (key.name === 'enter') {
      if (!this.kindAllowed()) return;
      if (!s.info) return;
      s.qualities = buildQualities(s.info, s.kind);
      s.qualityIndex = 0;
      s.phase = 'quality';
      return;
    }
    if (key.name === 'esc') {
      s.phase = 'home';
      return;
    }
    if (isChar(key, 'q')) this.quit();
  }

  private keysQuality(key: Key): void {
    const s = this.state;
    const last = Math.max(0, s.qualities.length - 1);
    if (key.name === 'up' || key.name === 'left') s.qualityIndex = Math.max(0, s.qualityIndex - 1);
    else if (key.name === 'down' || key.name === 'right') s.qualityIndex = Math.min(last, s.qualityIndex + 1);
    else if (key.name === 'home') s.qualityIndex = 0;
    else if (key.name === 'end') s.qualityIndex = last;
    else if (isSpace(key)) {
      const item = this.queueItemForCurrent(s.qualities[s.qualityIndex]);
      if (item) this.enqueue(item);
    }
    else if (key.name === 'enter') {
      s.phase = 'confirm';
      s.freeBytes = freeBytesOf(expandPath(s.outDir)) ?? s.freeBytes;
    } else if (key.name === 'esc') s.phase = 'kind';
    else if (isChar(key, 'q')) this.quit();
  }

  private keysConfirm(key: Key): void {
    const s = this.state;

    if (s.clipDraft.field) {
      this.editClip(key);
      return;
    }

    if (s.editingItems) {
      if (key.name === 'enter') {
        s.editingItems = false;
        const clean = (s.playlistItems ?? '').replace(/[^0-9,\-]/g, '');
        s.playlistItems = clean || undefined;
        this.toast(s.playlistItems ? `Einträge: ${s.playlistItems}` : 'Alle Einträge', C.mint);
        return;
      }
      if (key.name === 'esc') {
        s.editingItems = false;
        s.playlistItems = undefined;
        return;
      }
      const buf = { text: s.playlistItems ?? '', caret: (s.playlistItems ?? '').length };
      if (applyEdit(buf, key, 40)) s.playlistItems = buf.text;
      return;
    }

    if (s.editingDir) {
      if (key.name === 'enter') {
        s.editingDir = false;
        s.outDir = expandPath(s.outDir);
        s.dirCaret = s.outDir.length;
        s.freeBytes = freeBytesOf(s.outDir) ?? s.freeBytes;
        this.config = rememberDir(s.outDir);
        return;
      }
      if (key.name === 'esc') {
        s.editingDir = false;
        return;
      }
      const buf = { text: s.outDir, caret: s.dirCaret };
      if (applyEdit(buf, key)) {
        s.outDir = buf.text;
        s.dirCaret = buf.caret;
      }
      return;
    }

    if (isSpace(key)) {
      const item = this.queueItemForCurrent(s.qualities[s.qualityIndex]);
      if (item) this.enqueue(item);
      return;
    }
    if (isChar(key, 'k')) {
      this.cycleCookies();
      return;
    }
    if (isChar(key, 'u')) {
      this.cycleSubs();
      return;
    }
    if (isChar(key, 'b')) {
      this.toggleSetting('sponsorblock');
      return;
    }
    if (isChar(key, 'h')) {
      if (s.info && !s.info.chapters) {
        this.toast('Dieses Video hat keine Kapitel', C.faint);
        return;
      }
      this.toggleSetting('splitChapters');
      return;
    }
    if (isChar(key, 'i') && s.info?.playlist) {
      s.editingItems = true;
      if (!s.playlistItems && s.info.playlist.count) s.playlistItems = `1-${s.info.playlist.count}`;
      s.playlistItems = s.playlistItems ?? '';
      return;
    }
    if (key.name === 'tab') {
      this.cycleDir();
      return;
    }
    if (isChar(key, 'e')) {
      s.editingDir = true;
      s.dirCaret = s.outDir.length;
      return;
    }
    if (isChar(key, 'c')) {
      if (!s.deps.ffmpeg) {
        this.toast('Für Ausschnitte wird ffmpeg benötigt', C.amber);
        return;
      }
      this.startClipEdit();
      return;
    }
    if (isChar(key, 'x')) {
      if (s.clip) {
        s.clip = null;
        this.toast('Ausschnitt entfernt', C.faint);
      }
      return;
    }
    if (isChar(key, 'p') && s.info?.playlist) {
      s.playlist = !s.playlist;
      return;
    }
    if (key.name === 'enter') {
      this.startDownload();
      return;
    }
    if (key.name === 'esc' || key.name === 'left') {
      s.phase = 'quality';
      return;
    }
    if (isChar(key, 'q')) this.quit();
  }

  private cycleDir(): void {
    const s = this.state;
    const home = homedir();
    const candidates = [
      s.outDir,
      ...this.config.recentDirs,
      join(home, 'Downloads'),
      join(home, 'Movies'),
      join(home, 'Music'),
      process.cwd(),
    ];
    const unique = [...new Set(candidates.filter(Boolean).map((path) => expandPath(path)))];
    const current = expandPath(s.outDir);
    const index = unique.indexOf(current);
    const next = unique[(index + 1) % unique.length] ?? current;
    s.outDir = next;
    s.dirCaret = next.length;
    s.freeBytes = freeBytesOf(next);
    const free = s.freeBytes != null ? ` · frei ${fmtBytes(s.freeBytes)}` : '';
    this.toast(`${next.replace(home, '~')}${free}`, C.mint);
  }

  private startClipEdit(): void {
    const s = this.state;
    const duration = s.info?.duration;
    const end = s.clip?.end ?? (duration ? Math.min(duration, 60) : 60);
    const start = s.clip ? fmtTime(s.clip.start) : '0:00';
    const endText = s.clip ? fmtTime(s.clip.end) : fmtTime(end);
    s.clipDraft = {
      start,
      startCaret: start.length,
      end: endText,
      endCaret: endText.length,
      field: 'start',
      fresh: true,
    };
    s.clipError = undefined;
  }

  private editClip(key: Key): void {
    const s = this.state;
    const draft = s.clipDraft;

    if (key.name === 'esc') {
      draft.field = null;
      s.clipError = undefined;
      return;
    }

    if (key.name === 'enter') {
      if (draft.field === 'start') {
        const start = parseTime(draft.start);
        if (start == null) {
          s.clipError = 'Startzeit nicht lesbar (z. B. 0:30)';
          return;
        }
        draft.field = 'end';
        draft.fresh = true;
        s.clipError = undefined;
        return;
      }
      const parsed = buildClip(draft.start, draft.end, s.info?.duration);
      if (!parsed.ok) {
        s.clipError = parsed.message;
        return;
      }
      s.clip = parsed.clip;
      draft.field = null;
      draft.start = fmtTime(parsed.clip.start);
      draft.end = fmtTime(parsed.clip.end);
      s.clipError = undefined;
      this.toast('Ausschnitt gesetzt', C.mint);
      return;
    }

    const isStart = draft.field === 'start';
    const replaces = draft.fresh && (key.name === 'char' || key.name === 'backspace' || key.name === 'delete');
    const buf = replaces
      ? { text: '', caret: 0 }
      : isStart
        ? { text: draft.start, caret: draft.startCaret }
        : { text: draft.end, caret: draft.endCaret };
    if (replaces) draft.fresh = false;
    if (applyEdit(buf, key, 12)) {
      if (isStart) {
        draft.start = buf.text;
        draft.startCaret = buf.caret;
      } else {
        draft.end = buf.text;
        draft.endCaret = buf.caret;
      }
      s.clipError = undefined;
    }
  }

  private keysDownload(key: Key): void {
    const d = this.state.download;
    if (!d) return;
    if (d.cancelAsk) {
      if (key.name === 'enter') {
        this.cancelling = true;
        this.dlHandle?.cancel();
      } else if (key.name === 'esc') {
        d.cancelAsk = false;
      }
      return;
    }
    if (key.name === 'esc' || isChar(key, 'q')) d.cancelAsk = true;
  }

  private keysDone(key: Key): void {
    const s = this.state;
    const file = s.done?.files[0];

    if (key.name === 'enter') {
      if (s.queue.length) {
        this.startFromQueue();
        return;
      }
      this.resetHome();
      return;
    }
    if (isSpace(key)) {
      if (file) this.playFile(file);
      return;
    }
    if (isChar(key, 'f')) {
      if (file) this.revealFile(file);
      return;
    }
    if (isChar(key, 'y')) {
      if (file) this.copyPath(file);
      return;
    }
    if (isChar(key, 'o')) {
      this.openFolder(s.done?.dir ?? s.outDir);
      return;
    }
    if (key.name === 'esc') {
      this.resetHome();
      return;
    }
    if (isChar(key, 'q')) this.quit();
  }

  private keysError(key: Key): void {
    const s = this.state;
    if (isChar(key, 'k')) {
      this.cycleCookies();
      this.toast(s.settings.cookies ? `Cookies aus ${s.settings.cookies} gesetzt` : 'Cookies aus', C.violet);
      if (s.info) this.startDownload();
      else this.startProbe();
      return;
    }
    if (isChar(key, 'r')) {
      if (s.info) this.startDownload();
      else this.startProbe();
      return;
    }
    if (key.name === 'enter' || key.name === 'esc') {
      s.phase = s.info ? 'kind' : 'home';
      s.error = null;
      return;
    }
    if (isChar(key, 'q')) this.quit();
  }

  private kindAllowed(): boolean {
    const s = this.state;
    if (s.kind !== 'videoOnly' && !s.deps.ffmpeg) {
      this.toast('ffmpeg fehlt – nur stumme Videos möglich', C.amber);
      return false;
    }
    return true;
  }

  private startDownload(): void {
    const item = this.queueItemForCurrent(this.state.qualities[this.state.qualityIndex]);
    if (item) this.beginDownload(item);
  }

  /** Turn the current selection into a queue entry. */
  private queueItemForCurrent(quality: QualityChoice | undefined): QueueItem | null {
    const s = this.state;
    const info = s.info;
    if (!info || !this.kindAllowed()) return null;
    return {
      url: s.playlist ? s.url : info.url,
      title: info.title,
      kind: s.kind,
      height: quality?.height,
      kbps: quality?.format === 'flac' ? undefined : quality?.kbps,
      audioFormat: quality?.format,
      clip: s.clip ?? undefined,
      playlist: s.playlist,
      playlistItems: s.playlist ? s.playlistItems : undefined,
      id: info.id,
      bytes: quality?.bytes,
      label: quality?.label,
      note: quality?.note,
    };
  }

  private enqueue(item: QueueItem): void {
    const s = this.state;
    if (item.id && s.archive.includes(item.id)) {
      this.toast('Schon einmal geladen – kommt trotzdem in die Warteschlange', C.amber);
    } else {
      this.toast(`${s.queue.length + 1}. Download eingereiht`, C.violet);
    }
    s.queue.push(item);
  }

  private startFromQueue(): void {
    const s = this.state;
    const item = s.queue.shift();
    if (!item) return;
    if (s.queue.length) this.toast(`${s.queue.length} weitere in der Warteschlange`, C.violet);
    this.beginDownload(item);
  }

  private beginDownload(item: QueueItem): void {
    const s = this.state;
    const dir = expandPath(s.outDir);
    s.outDir = dir;
    s.dirCaret = dir.length;

    try {
      mkdirSync(dir, { recursive: true });
    } catch (err) {
      this.toast(`Ordner nicht nutzbar: ${(err as Error).message}`, C.red);
      return;
    }

    if (item.bytes && s.freeBytes != null && item.bytes > s.freeBytes) {
      this.toast('Wenig Platz auf dem Datenträger', C.amber);
    }

    const sameVideo = s.info?.url === item.url;
    this.config = rememberDir(dir);
    this.currentItem = item;
    this.cancelling = false;
    this.rateRef = null;
    s.error = null;
    s.done = null;
    s.editingDir = false;
    s.editingItems = false;
    s.clipDraft.field = null;
    s.url = item.url;
    s.caret = item.url.length;
    s.info = {
      id: item.id ?? '',
      title: item.title,
      url: item.url,
      isLive: false,
      heights: [],
      chapters: 0,
      thumbnail: sameVideo ? s.info?.thumbnail : undefined,
      uploader: sameVideo ? s.info?.uploader : undefined,
      duration: sameVideo ? s.info?.duration : undefined,
    };
    s.kind = item.kind;
    s.kindIndex = Math.max(0, KINDS.indexOf(item.kind));
    s.qualities = [
      {
        key: 'queued',
        label: item.label ?? 'Beste Qualität',
        note: item.note ?? '',
        height: item.height,
        kbps: item.kbps,
        format: item.audioFormat,
        bytes: item.bytes,
      },
    ];
    s.qualityIndex = 0;
    s.playlist = item.playlist;
    s.clip = item.clip ?? null;
    s.download = {
      percent: 0,
      target: 0,
      filePercent: 0,
      stage: 'start',
      part: 0,
      parts: 0,
      startedAt: Date.now(),
      files: [],
      cancelAsk: false,
      rateHistory: [],
      bytesTotal: item.bytes,
    };
    s.phase = 'download';

    this.dlHandle = download(
      {
        url: item.url,
        kind: item.kind,
        height: item.height,
        kbps: item.audioFormat === 'flac' ? undefined : item.kbps,
        audioFormat: item.audioFormat,
        clip: item.clip,
        dir,
        playlist: item.playlist,
        playlistItems: item.playlist ? item.playlistItems : undefined,
        id: item.id,
        cookies: s.settings.cookies,
        subs: s.settings.subs,
        sponsorblock: s.settings.sponsorblock,
        splitChapters: s.settings.splitChapters,
      },
      {
        onProgress: (p) => this.onProgress(p),
        onStage: (stage, detail) => {
          const d = s.download;
          if (!d) return;
          d.stage = stage;
          d.stageDetail = detail;
        },
        onDone: (result) => this.onDownloadDone(result),
      },
    );
  }

  private cycleCookies(): void {
    const s = this.state;
    const order: Array<CookieSource | null> = [null, ...COOKIE_SOURCES];
    const index = order.indexOf(s.settings.cookies);
    const next = order[(index + 1) % order.length] ?? null;
    s.settings = { ...s.settings, cookies: next };
    this.config = saveSettings({ cookies: next });
  }

  private cycleSubs(): void {
    const s = this.state;
    const index = SUB_MODES.indexOf(s.settings.subs);
    const next = SUB_MODES[(index + 1) % SUB_MODES.length]!;
    s.settings = { ...s.settings, subs: next };
    this.config = saveSettings({ subs: next });
    this.toast(next === 'off' ? 'Untertitel aus' : `Untertitel: ${next}`, C.violet);
  }

  private toggleSetting(name: 'sponsorblock' | 'splitChapters'): void {
    const s = this.state;
    const next = !s.settings[name];
    s.settings = { ...s.settings, [name]: next };
    this.config = saveSettings({ [name]: next });
    const label = name === 'sponsorblock' ? 'SponsorBlock' : 'Kapitel trennen';
    this.toast(`${label}: ${next ? 'an' : 'aus'}`, next ? C.mint : C.faint);
  }

  private loadMore(): void {
    const s = this.state;
    const list = s.search;
    if (!list) return;
    if (list.entries.length < s.searchCount) {
      this.toast('Keine weiteren Treffer', C.faint);
      return;
    }
    s.searchCount = Math.min(60, s.searchCount + 15);
    this.startSearch(list.query, true);
  }

  private playFile(path: string): void {
    const cmd =
      process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
    this.toast(this.runDetached(cmd, [path]) ? 'Wiedergabe gestartet' : 'Konnte nicht geöffnet werden', C.mint);
  }

  private revealFile(path: string): void {
    const ok =
      process.platform === 'darwin'
        ? this.runDetached('open', ['-R', path])
        : process.platform === 'win32'
          ? this.runDetached('explorer', ['/select,', path])
          : this.runDetached('xdg-open', [dirname(path)]);
    this.toast(ok ? 'Im Dateimanager gezeigt' : 'Dateimanager nicht erreichbar', ok ? C.mint : C.red);
  }

  private copyPath(path: string): void {
    const cmd = process.platform === 'darwin' ? 'pbcopy' : process.platform === 'win32' ? 'clip' : 'xclip';
    try {
      const child = spawn(cmd, process.platform === 'linux' ? ['-selection', 'clipboard'] : [], {
        stdio: ['pipe', 'ignore', 'ignore'],
      });
      child.stdin?.end(path);
      this.toast('Pfad kopiert', C.mint);
    } catch {
      this.toast('Kopieren nicht möglich', C.red);
    }
  }

  private runDetached(cmd: string, args: string[]): boolean {
    try {
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
      child.unref();
      return true;
    } catch {
      return false;
    }
  }

  private onProgress(p: ProgressSnapshot): void {
    const d = this.state.download;
    if (!d) return;

    d.filePercent = p.percent;
    d.speed = p.speed;
    d.eta = p.eta;
    d.downloaded = p.downloaded;
    d.total = p.total;
    if (p.parts > 0) d.parts = p.parts;
    if (p.part > 0) d.part = p.part;
    if (p.playlistIndex && p.playlistCount) {
      d.item = { index: p.playlistIndex, count: p.playlistCount };
    }

    this.sampleRate(d, p);

    let overall = p.percent;
    if (d.item && d.item.count > 1) {
      overall = (((d.item.index - 1) + p.percent / 100) / d.item.count) * 100;
    } else if (d.parts > 1 && d.part > 0) {
      overall = (((d.part - 1) + p.percent / 100) / d.parts) * 100;
    }
    d.target = Math.min(100, Math.max(d.target, overall));
  }

  /** Derive a stable transfer rate and ETA from the byte counters. */
  private sampleRate(d: DownloadView, p: ProgressSnapshot): void {
    const done = parseSize(p.downloaded);
    if (done == null) {
      if (!d.rateBps) {
        const fallback = parseSize(p.speed);
        if (fallback) d.rateBps = fallback;
      }
      return;
    }

    d.bytesDone = done;
    const total = parseSize(p.total);
    if (total && total > 0) d.bytesTotal = Math.max(d.bytesTotal ?? 0, total);

    const now = Date.now();
    const ref = this.rateRef;
    if (!ref || done < ref.bytes) {
      this.rateRef = { bytes: done, at: now };
      return;
    }
    const dt = (now - ref.at) / 1000;
    if (dt < 0.35) return;
    const instant = (done - ref.bytes) / dt;
    this.rateRef = { bytes: done, at: now };
    if (!Number.isFinite(instant) || instant <= 0) return;

    d.rateBps = d.rateBps ? d.rateBps * 0.65 + instant * 0.35 : instant;
    d.rateHistory.push(d.rateBps);
    if (d.rateHistory.length > 64) d.rateHistory.shift();
  }

  private onDownloadDone(result: DownloadResult): void {
    this.dlHandle = null;
    const s = this.state;
    const d = s.download;

    if (this.cancelling) {
      this.cancelling = false;
      s.download = null;
      s.phase = 'home';
      this.toast('Download abgebrochen', C.amber);
      return;
    }

    if (!result.ok) {
      s.download = null;
      s.error = {
        title: 'Download fehlgeschlagen',
        detail: result.error,
        ...explainError(result.error),
      };
      s.phase = 'error';
      return;
    }

    this.config = rememberDownload(this.currentItem?.id ?? s.info?.id);
    s.archive = this.config.archive;
    this.currentItem = null;

    s.done = {
      files: result.files,
      dir: s.outDir,
      seconds: (Date.now() - (d?.startedAt ?? Date.now())) / 1000,
      at: Date.now(),
      skipped: result.skipped,
    };
    s.download = null;
    s.phase = 'done';

    this.loadDoneThumbnail(s.done);

    if (s.autoQueue && s.queue.length) {
      setTimeout(() => {
        if (this.alive && this.state.phase === 'done' && this.state.queue.length) this.startFromQueue();
      }, 1300);
    }
  }

  private loadDoneThumbnail(done: NonNullable<AppState['done']>): void {
    const info = this.state.info;
    if (!this.state.deps.ffmpeg) return;
    const url = info?.thumbnail ?? (info?.id ? `https://i.ytimg.com/vi/${info.id}/hqdefault.jpg` : undefined);
    if (!url) return;

    // Fit the card: 3 rows chrome on top, 3 footer, wording and files below the image.
    const filesShown = Math.min(done.files.length, 3) + (done.files.length > 3 ? 1 : 0);
    const available = this.term.rows - 6;
    const maxRows = Math.max(3, available - 7 - filesShown);
    let cols = Math.max(20, Math.min(THUMB_W, this.term.cols - 34));
    let rows = Math.max(3, Math.round((cols * 9) / 32));
    if (rows > maxRows) {
      rows = maxRows;
      cols = Math.max(18, Math.round((rows * 32) / 9));
    }
    const cached = thumbOf(url, cols, rows);
    if (cached) {
      done.thumb = cached;
      return;
    }
    // Keep the card stable by reserving the space while the image is in flight.
    done.thumb = { w: cols, h: rows, rgb: Buffer.alloc(cols * rows * 2 * 3) };
    void loadThumb(url, cols, rows).then((thumb) => {
      if (!this.alive) return;
      if (this.state.done !== done) return;
      done.thumb = thumb ?? null;
    });
  }

  private resetHome(): void {
    const s = this.state;
    s.phase = 'home';
    s.url = '';
    s.caret = 0;
    s.inputError = undefined;
    s.search = null;
    s.info = null;
    s.qualities = [];
    s.qualityIndex = 0;
    s.kindIndex = 0;
    s.kind = 'video';
    s.playlist = false;
    s.clip = null;
    s.clipDraft = emptyClipDraft();
    s.clipError = undefined;
    s.download = null;
    s.done = null;
    s.error = null;
    s.editingDir = false;
    s.editingItems = false;
    s.playlistItems = undefined;
    s.historyIndex = -1;
    s.queueIndex = 0;
    s.queueReturn = undefined;
  }

  private toast(text: string, color: number): void {
    const now = Date.now();
    const toast: Toast = { text, color, at: now, until: now + 2800 };
    this.state.toast = toast;
  }

  private openFolder(dir: string): void {
    const cmd =
      process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
    try {
      const child = spawn(cmd, [dir], { detached: true, stdio: 'ignore' });
      child.unref();
      this.toast('Ordner geöffnet', C.mint);
    } catch (err) {
      this.toast(`Ordner konnte nicht geöffnet werden`, C.red);
    }
  }

  quit(): void {
    this.probeHandle?.cancel();
    this.probeHandle = null;
    this.searchHandle?.cancel();
    this.searchHandle = null;
    this.dlHandle?.cancel();
    this.dlHandle = null;
    this.cleanup();
    process.exit(0);
  }

  private cleanup = (): void => {
    if (!this.alive) return;
    this.alive = false;
    if (this.frameTimer) {
      clearInterval(this.frameTimer);
      this.frameTimer = null;
    }
    process.off('exit', this.cleanup);
    this.term.exit();
  };

  private onSignal = (): void => {
    this.quit();
  };

  private onFatal = (err: Error): void => {
    this.cleanup();
    // eslint-disable-next-line no-console
    console.error(err?.stack ?? String(err));
    process.exit(1);
  };
}
