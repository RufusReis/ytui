import { spawn } from 'node:child_process';
import { readdirSync, statSync, type Stats } from 'node:fs';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';
import { clipSection, clipSlug, type ClipRange } from './clip.ts';

export type Kind = 'video' | 'videoOnly' | 'audio';
export type AudioFormat = 'mp3' | 'm4a' | 'opus' | 'flac';
export type DownloadStage = 'start' | 'meta' | 'download' | 'merge' | 'convert' | 'metadata' | 'done' | 'skip';

export interface HeightInfo {
  height: number;
  fps?: number;
  bytes?: number;
}

export interface VideoInfo {
  id: string;
  title: string;
  uploader?: string;
  duration?: number;
  viewCount?: number;
  isLive: boolean;
  url: string;
  thumbnail?: string;
  playlist?: { title: string; count: number };
  heights: HeightInfo[];
  audioBytes?: number;
  audioKbps?: number;
  /** Number of chapters the video has, 0 when none. */
  chapters: number;
}

export interface ProbeHandle {
  cancel(): void;
}

export interface ProgressSnapshot {
  percent: number;
  speed?: string;
  eta?: string;
  downloaded?: string;
  total?: string;
  part: number;
  parts: number;
  playlistIndex?: number;
  playlistCount?: number;
}

export interface DownloadOptions {
  url: string;
  kind: Kind;
  /** Browser to pull login cookies from, e.g. "chrome". */
  cookies?: string | null;
  /** Subtitle mode: off, de, en or de+en. */
  subs?: 'off' | 'de' | 'en' | 'de+en';
  sponsorblock?: boolean;
  splitChapters?: boolean;
  /** yt-dlp playlist item selection like "1-3,7". */
  playlistItems?: string;
  height?: number;
  kbps?: number;
  dir: string;
  playlist: boolean;
  id?: string;
  clip?: ClipRange;
  audioFormat?: AudioFormat;
}

export interface SearchEntry {
  id: string;
  title: string;
  uploader?: string;
  duration?: number;
  url: string;
  /** Preview image for the result list. */
  thumbUrl?: string;
  views?: number;
  isPlaylist: boolean;
}

export interface SearchHandle {
  cancel(): void;
}

export interface DownloadResult {
  ok: boolean;
  code: number | null;
  error?: string;
  files: string[];
  skipped: boolean;
}

export interface DownloadCallbacks {
  onProgress(p: ProgressSnapshot): void;
  onStage(stage: DownloadStage, detail?: string): void;
  onDone(result: DownloadResult): void;
}

export interface DownloadHandle {
  cancel(): void;
}

const PROGRESS_TEMPLATE =
  'download:YTPROG|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|' +
  '%(progress._downloaded_bytes_str)s|%(progress._total_bytes_estimate_str)s|' +
  '%(info.playlist_index)s|%(info.n_entries)s';

function ytError(stderr: string): string {
  const lines = stderr
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const errorLine = [...lines].reverse().find((line) => /^error:/i.test(line));
  if (errorLine) return errorLine.replace(/^error:\s*/i, '');
  return lines.slice(-4).join('\n') || 'yt-dlp wurde mit einem Fehler beendet.';
}

function num(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseFloat(value.replace(',', '.').replace('%', '').trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

function clean(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const v = value.trim();
  if (!v || /^(na|n\/a|unknown|none|\?)$/i.test(v) || /^unknown/i.test(v)) return undefined;
  return v;
}

function intOf(value: string | undefined): number | undefined {
  const n = num(value);
  if (n == null || n <= 0) return undefined;
  return Math.round(n);
}

function sizeResolver(duration: number | undefined): (f: any) => number | undefined {
  return (f: any) => {
    if (typeof f.filesize === 'number' && f.filesize > 0) return f.filesize;
    if (typeof f.filesize_approx === 'number' && f.filesize_approx > 0) return f.filesize_approx;
    if (duration && typeof f.tbr === 'number' && f.tbr > 0) {
      return Math.round(((f.tbr * 1000) / 8) * duration);
    }
    return undefined;
  };
}

export function parseInfo(raw: any, url: string): VideoInfo {
  const entries = Array.isArray(raw?.entries) ? raw.entries.filter(Boolean) : null;
  if (raw?._type === 'playlist' || entries) {
    const count = entries?.length || raw?.playlist_count || 0;
    const title = String(raw?.title ?? 'Playlist');
    return {
      id: String(raw?.id ?? ''),
      title,
      uploader: raw?.uploader ?? raw?.channel ?? undefined,
      isLive: false,
      url,
      thumbnail: thumbnailOf(raw),
      playlist: { title, count },
      heights: [],
      chapters: 0,
    };
  }

  const duration = typeof raw?.duration === 'number' ? raw.duration : undefined;
  const formats: any[] = Array.isArray(raw?.formats) ? raw.formats : [];
  const sizeOf = sizeResolver(duration);

  const best = new Map<number, { info: HeightInfo; score: number }>();
  for (const f of formats) {
    if (!f || typeof f.height !== 'number') continue;
    if (!f.vcodec || f.vcodec === 'none') continue;
    const score = (typeof f.fps === 'number' ? f.fps : 0) * 10 + (typeof f.tbr === 'number' ? f.tbr : 0);
    const prev = best.get(f.height);
    if (prev && prev.score >= score) continue;
    best.set(f.height, {
      info: {
        height: f.height,
        fps: typeof f.fps === 'number' ? Math.round(f.fps) : undefined,
        bytes: sizeOf(f),
      },
      score,
    });
  }

  if (best.size === 0 && typeof raw?.height === 'number') {
    best.set(raw.height, { info: { height: raw.height, fps: undefined, bytes: undefined }, score: 0 });
  }

  let audioBytes: number | undefined;
  let audioKbps: number | undefined;
  for (const f of formats) {
    if (!f) continue;
    const isAudio = (!f.vcodec || f.vcodec === 'none') && f.acodec && f.acodec !== 'none';
    if (!isAudio) continue;
    const abr = typeof f.abr === 'number' ? Math.round(f.abr) : undefined;
    const bytes = sizeOf(f);
    if (abr && (!audioKbps || abr > audioKbps)) audioKbps = abr;
    if (bytes && (!audioBytes || bytes > audioBytes)) audioBytes = bytes;
  }

  return {
    id: String(raw?.id ?? ''),
    title: String(raw?.title ?? 'Unbenannt'),
    uploader: raw?.uploader ?? raw?.channel ?? undefined,
    thumbnail: thumbnailOf(raw),
    duration,
    viewCount: typeof raw?.view_count === 'number' ? raw.view_count : undefined,
    isLive: Boolean(raw?.is_live),
    url,
    heights: [...best.values()]
      .map((entry) => entry.info)
      .sort((a, b) => b.height - a.height),
    audioBytes,
    audioKbps,
    chapters: Array.isArray(raw?.chapters) ? raw.chapters.length : 0,
  };
}

/** Flat search results carry no channel name, only its URL. */
function channelOf(entry: any): string | undefined {
  const direct = entry?.channel ?? entry?.uploader ?? entry?.creators?.[0];
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const url = entry?.channel_url ?? entry?.uploader_url;
  if (typeof url !== 'string' || !url) return undefined;
  const handle = /\/(@[^/?#]+)/.exec(url)?.[1];
  if (handle) return decodeURIComponent(handle);
  const legacy = /\/(?:user|c)\/([^/?#]+)/.exec(url)?.[1];
  return legacy ? decodeURIComponent(legacy).replace(/^@/, '') : undefined;
}

/** Pick the widest thumbnail yt-dlp offers. */
function thumbnailOf(raw: any): string | undefined {
  if (typeof raw?.thumbnail === 'string' && raw.thumbnail) return raw.thumbnail;
  const list: any[] = Array.isArray(raw?.thumbnails) ? raw.thumbnails : [];
  let best: { url: string; width: number } | undefined;
  for (const entry of list) {
    if (!entry || typeof entry.url !== 'string') continue;
    const width = typeof entry.width === 'number' ? entry.width : 0;
    if (!best || width > best.width) best = { url: entry.url, width };
  }
  return best?.url;
}

export interface SearchOptions {
  /** How many results to ask YouTube for. */
  count?: number;
  cookies?: string | null;
}

/** Search YouTube and return the flat result list. */
export function search(
  query: string,
  opts: SearchOptions,
  cb: (err: Error | null, entries?: SearchEntry[]) => void,
): SearchHandle {
  const count = Math.max(1, Math.min(60, opts.count ?? 15));
  const child = spawn(
    'yt-dlp',
    [
      '-J',
      '--flat-playlist',
      '--no-warnings',
      '--no-progress',
      '--no-colors',
      '--socket-timeout',
      '15',
      '--retries',
      '3',
      ...(opts.cookies ? ['--cookies-from-browser', opts.cookies] : []),
      `ytsearch${count}:${query}`,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let stdout = '';
  let stderr = '';
  let done = false;
  const timer = setTimeout(() => {
    if (done) return;
    done = true;
    child.kill('SIGTERM');
    cb(new Error('Die Suche hat zu lange gedauert.'));
  }, 60_000);

  const finish = (err: Error | null, entries?: SearchEntry[]): void => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    cb(err, entries);
  };

  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-8000);
  });
  child.on('error', (err: NodeJS.ErrnoException) => {
    finish(new Error(err.code === 'ENOENT' ? 'yt-dlp wurde nicht gefunden.' : err.message));
  });
  child.on('close', (code) => {
    if (done) return;
    if (code !== 0) return finish(new Error(ytError(stderr)));
    try {
      const raw = JSON.parse(stdout);
      const list: any[] = Array.isArray(raw?.entries) ? raw.entries.filter(Boolean) : [];
      const entries: SearchEntry[] = list.slice(0, count).map((entry) => ({
        id: String(entry.id ?? ''),
        title: String(entry.title ?? 'Unbenannt'),
        uploader: channelOf(entry),
        duration: typeof entry.duration === 'number' ? entry.duration : undefined,
        url: String(entry.webpage_url ?? entry.url ?? `https://www.youtube.com/watch?v=${entry.id ?? ''}`),
        thumbUrl: thumbnailOf(entry) ?? (entry.id ? `https://i.ytimg.com/vi/${entry.id}/mqdefault.jpg` : undefined),
        views: typeof entry.view_count === 'number' ? entry.view_count : undefined,
        isPlaylist: entry._type === 'playlist',
      }));
      finish(null, entries);
    } catch {
      finish(new Error('Die Suchergebnisse konnten nicht gelesen werden.'));
    }
  });

  return {
    cancel: () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill('SIGTERM');
    },
  };
}

export function probe(
  url: string,
  cb: (err: Error | null, info?: VideoInfo) => void,
  opts: { cookies?: string | null } = {},
): ProbeHandle {
  const child = spawn(
    'yt-dlp',
    [
      '-J',
      '--no-warnings',
      '--no-progress',
      '--no-colors',
      '--flat-playlist',
      '--socket-timeout',
      '15',
      '--retries',
      '3',
      ...(opts.cookies ? ['--cookies-from-browser', opts.cookies] : []),
      url,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let stdout = '';
  let stderr = '';
  let done = false;
  const timer = setTimeout(() => {
    if (done) return;
    done = true;
    child.kill('SIGTERM');
    cb(new Error('Zeitüberschreitung beim Laden der Video-Informationen.'));
  }, 90_000);

  const finish = (err: Error | null, info?: VideoInfo): void => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    cb(err, info);
  };

  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-20000);
  });
  child.on('error', (err: NodeJS.ErrnoException) => {
    finish(
      new Error(
        err.code === 'ENOENT'
          ? 'yt-dlp wurde nicht gefunden. Installieren mit: brew install yt-dlp'
          : err.message,
      ),
    );
  });
  child.on('close', (code) => {
    if (done) return;
    if (code !== 0) return finish(new Error(ytError(stderr)));
    try {
      finish(null, parseInfo(JSON.parse(stdout), url));
    } catch {
      finish(new Error('Die Antwort von yt-dlp konnte nicht gelesen werden.'));
    }
  });

  return {
    cancel: () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill('SIGTERM');
    },
  };
}

export function buildDownloadArgs(o: DownloadOptions): string[] {
  const args = [
    '--newline',
    '--no-colors',
    '--progress',
    '--progress-template',
    PROGRESS_TEMPLATE,
    '--socket-timeout',
    '15',
    '--retries',
    '5',
    '--fragment-retries',
    '10',
    '--concurrent-fragments',
    '4',
    '--no-warnings',
    '--embed-metadata',
  ];

  if (o.cookies) args.push('--cookies-from-browser', o.cookies);
  if (o.sponsorblock) args.push('--sponsorblock-remove', 'sponsor,selfpromo,interaction');
  if (o.splitChapters) args.push('--split-chapters');
  if (o.playlist && o.playlistItems) args.push('--playlist-items', o.playlistItems);

  if (o.subs && o.subs !== 'off') {
    const langs = o.subs === 'de' ? 'de.*,de' : o.subs === 'en' ? 'en.*,en' : 'de.*,de,en.*,en';
    args.push('--write-subs', '--write-auto-subs', '--sub-langs', langs, '--convert-subs', 'srt');
    if (o.kind !== 'audio') args.push('--embed-subs');
  }

  if (o.playlist && o.playlistItems) {
    // A selection still belongs to the playlist run above; nothing else to do.
  }

  if (o.playlist) {
    args.push('--yes-playlist', '--ignore-errors');
  } else {
    args.push('--no-playlist');
  }

  const safeDir = o.dir.replace(/%/g, '%%');
  const suffix = o.clip ? ` [${clipSlug(o.clip)}]` : '';
  const base = o.clip ? '%(title).100B' : '%(title).120B';
  args.push('-o', join(safeDir, `${base} [%(id)s]${suffix}.%(ext)s`));

  if (o.kind === 'audio') {
    const format = o.audioFormat ?? 'mp3';
    args.push('-f', 'ba/b', '-x', '--audio-format', format);
    if (format === 'flac') args.push('--audio-quality', '0');
    else args.push('--audio-quality', `${o.kbps ?? 192}K`);
    if (format === 'mp3' || format === 'm4a') {
      args.push('--embed-thumbnail', '--convert-thumbnails', 'jpg');
    }
  } else if (o.kind === 'videoOnly') {
    const h = o.height ? `[height<=${o.height}]` : '';
    args.push('-f', `bv*${h}[vcodec^=avc1]/bv*${h}/bv*`, '--merge-output-format', 'mp4');
  } else {
    const h = o.height ? `[height<=${o.height}]` : '';
    args.push('-f', `bv*${h}[vcodec^=avc1]+ba[ext=m4a]/bv*${h}+ba/b`, '--merge-output-format', 'mp4');
  }

  if (o.clip) {
    args.push('--download-sections', clipSection(o.clip), '--force-keyframes-at-cuts');
  }

  args.push(o.url);
  return args;
}

export function findRecentFiles(dir: string, since: number): string[] {
  try {
    return readdirSync(dir)
      .filter((name) => !/\.(part|ytdl|temp)$/i.test(name))
      .map((name) => {
        const path = join(dir, name);
        try {
          return { path, stat: statSync(path) };
        } catch {
          return null;
        }
      })
      .filter((entry): entry is { path: string; stat: Stats } => entry !== null && entry.stat.isFile())
      .filter((entry) => entry.stat.mtimeMs >= since - 3000)
      .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)
      .map((entry) => entry.path);
  } catch {
    return [];
  }
}

export function download(o: DownloadOptions, cb: DownloadCallbacks): DownloadHandle {
  const startedAt = Date.now();
  const args = buildDownloadArgs(o);
  const child = spawn('yt-dlp', args, { stdio: ['ignore', 'pipe', 'pipe'] });

  const explicitFiles: string[] = [];
  let part = 0;
  let expectedParts = 0;
  let skipped = false;
  let stderrTail = '';
  let finished = false;

  const finish = (result: DownloadResult): void => {
    if (finished) return;
    finished = true;
    cb.onDone(result);
  };

  child.on('error', (err: NodeJS.ErrnoException) => {
    finish({
      ok: false,
      code: null,
      error:
        err.code === 'ENOENT'
          ? 'yt-dlp wurde nicht gefunden. Installieren mit: brew install yt-dlp'
          : err.message,
      files: [],
      skipped: false,
    });
  });

  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    stderrTail = (stderrTail + chunk).slice(-8000);
  });

  const reader = createInterface({ input: child.stdout });
  reader.on('line', (raw: string) => {
    const line = raw.replace(/\s+$/, '');
    if (!line) return;

    if (line.startsWith('YTPROG|')) {
      const fields = line.split('|');
      const percent = num(fields[1]);
      if (percent == null) return;
      cb.onProgress({
        percent: Math.max(0, Math.min(100, percent)),
        speed: clean(fields[2]),
        eta: clean(fields[3]),
        downloaded: clean(fields[4]),
        total: clean(fields[5]),
        part,
        parts: expectedParts,
        playlistIndex: intOf(fields[6]),
        playlistCount: intOf(fields[7]),
      });
      return;
    }

    const fallback = /^\[download\]\s+(\d+(?:[.,]\d+)?)%\s+of\s+~?\s*([\d.]+\s*\w+)/.exec(line);
    if (fallback) {
      cb.onProgress({
        percent: Number.parseFloat(fallback[1]!.replace(',', '.')),
        total: fallback[2]!.trim(),
        part,
        parts: expectedParts,
      });
      return;
    }

    if (line.startsWith('[download] Destination:')) {
      part++;
      cb.onStage('download', line.slice('[download] Destination:'.length).trim());
      return;
    }

    if (/^\[download\].*has already been downloaded/i.test(line)) {
      skipped = true;
      cb.onStage('skip');
      return;
    }

    const merge = /^\[Merger\] Merging formats into "(.+)"$/.exec(line);
    if (merge) {
      explicitFiles.push(merge[1]!);
      cb.onStage('merge', basename(merge[1]!));
      return;
    }

    if (line.startsWith('[ExtractAudio]')) {
      const dest = /Destination:\s*(.+)$/.exec(line);
      if (dest) explicitFiles.push(dest[1]!.trim());
      cb.onStage('convert', dest ? basename(dest[1]!.trim()) : undefined);
      return;
    }

    if (/^\[(Metadata|EmbedThumbnail|EmbedSubtitle)\]/.test(line)) {
      cb.onStage('metadata');
      return;
    }

    if (/^\[(Fixup|VideoConvertor|VideoRemuxer|Split)\]/.test(line)) {
      cb.onStage('merge');
      return;
    }

    const formatLine = /Downloading (\d+) format\(s\):\s*(\S+)/.exec(line);
    if (formatLine) {
      expectedParts = formatLine[2]!.split('+').length;
      cb.onStage('download');
      return;
    }
  });

  child.on('close', (code) => {
    reader.close();
    if (finished) return;
    if (code === 0) {
      const recent = findRecentFiles(o.dir, startedAt).filter((path) => !/\.f\d+\.\w+$/i.test(path));
      const filtered = o.id && !o.playlist ? recent.filter((path) => path.includes(o.id!)) : recent;
      const files = [...new Set([...explicitFiles, ...filtered])];
      cb.onStage('done');
      finish({ ok: true, code, files, skipped });
    } else {
      finish({
        ok: false,
        code,
        error: ytError(stderrTail) || `yt-dlp wurde mit Code ${code} beendet.`,
        files: [],
        skipped,
      });
    }
  });

  return {
    cancel: () => {
      if (finished) return;
      child.kill('SIGTERM');
      setTimeout(() => {
        if (!finished) child.kill('SIGKILL');
      }, 2500);
    },
  };
}
