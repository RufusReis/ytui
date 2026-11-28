import { fmtBytes, fmtDuration } from './ui/format.ts';
import type { AudioFormat, Kind, VideoInfo } from './ytdlp.ts';

export const KINDS: Kind[] = ['video', 'videoOnly', 'audio'];

export function kindLabel(kind: Kind): string {
  switch (kind) {
    case 'video':
      return 'Video + Audio';
    case 'videoOnly':
      return 'Nur Video';
    case 'audio':
      return 'Nur Audio';
  }
}

export function kindDescription(kind: Kind): string {
  switch (kind) {
    case 'video':
      return 'mp4 · mit Ton';
    case 'videoOnly':
      return 'mp4 / webm · ohne Ton';
    case 'audio':
      return 'mp3 · m4a · opus · flac';
  }
}

export interface QualityChoice {
  key: string;
  label: string;
  note: string;
  height?: number;
  kbps?: number;
  bytes?: number;
  format?: AudioFormat;
}

interface AudioChoice {
  format: AudioFormat;
  /** Bitrate used for the conversion, and for the size estimate on flac too. */
  kbps: number;
  label: string;
  note: string;
}

const AUDIO_CHOICES: AudioChoice[] = [
  { format: 'mp3', kbps: 320, label: 'MP3 · 320 kbps', note: 'läuft überall' },
  { format: 'm4a', kbps: 256, label: 'M4A · 256 kbps', note: 'AAC · Apple & Android' },
  { format: 'opus', kbps: 160, label: 'Opus · 160 kbps', note: 'kleinste Datei' },
  { format: 'flac', kbps: 700, label: 'FLAC · verlustfrei', note: 'Original, groß' },
];

const RES_NAMES: Record<number, string> = {
  4320: '8K',
  2160: '4K',
  1440: '2K',
  1080: 'Full HD',
  720: 'HD',
  480: 'SD',
  360: 'SD',
  240: 'niedrig',
  144: 'niedrig',
};

const FALLBACK_HEIGHTS = [2160, 1440, 1080, 720, 480, 360];

function qualityNote(parts: Array<string | undefined>): string {
  return parts.filter(Boolean).join(' · ');
}

/** Build the quality list for a video and download kind. */
export function buildQualities(info: VideoInfo, kind: Kind): QualityChoice[] {
  if (kind === 'audio') {
    return AUDIO_CHOICES.map((choice) => {
      const bytes = info.duration ? Math.round((choice.kbps * 1000 * info.duration) / 8) : undefined;
      return {
        key: `a-${choice.format}`,
        label: choice.label,
        note: qualityNote([choice.note, bytes ? `~ ${fmtBytes(bytes)}` : undefined]),
        kbps: choice.kbps,
        bytes,
        format: choice.format,
      };
    });
  }

  const heights = info.heights.length
    ? info.heights
    : FALLBACK_HEIGHTS.map((height) => ({ height, bytes: undefined, fps: undefined }));

  const audioBytes = info.audioBytes;
  const out: QualityChoice[] = [];

  const best = heights[0];
  if (best) {
    const bytes =
      kind === 'video' && best.bytes && audioBytes ? best.bytes + audioBytes : best.bytes;
    out.push({
      key: 'best',
      label: 'Beste Qualität',
      note: qualityNote([
        best.fps ? `${best.height}p${best.fps}` : `${best.height}p`,
        fmtBytesShortSafe(bytes, kind),
      ]),
      height: undefined,
      bytes,
    });
  }

  for (const h of heights) {
    const bytes = kind === 'video' && h.bytes && audioBytes ? h.bytes + audioBytes : h.bytes;
    const resName = RES_NAMES[h.height];
    out.push({
      key: `h${h.height}`,
      label: resName ? `${h.height}p · ${resName}` : `${h.height}p`,
      note: qualityNote([
        h.fps && h.fps > 30 ? `${h.fps} fps` : undefined,
        fmtBytesShortSafe(bytes, kind),
      ]),
      height: h.height,
      bytes,
    });
  }

  return out;
}

function fmtBytesShortSafe(bytes: number | undefined, kind: Kind): string {
  if (!bytes) return kind === 'videoOnly' ? 'Größe unbekannt' : 'Größe unbekannt';
  return `~ ${fmtBytes(bytes)}`;
}

export function kindSummary(info: VideoInfo, kind: Kind, quality: QualityChoice | undefined): string {
  const bits = [kindLabel(kind)];
  if (quality) bits.push(quality.label);
  if (kind === 'video' || kind === 'videoOnly') bits.push('mp4');
  if (kind === 'audio' && !quality?.format) bits.push('mp3');
  if (info.isLive) bits.push('Live');
  return bits.join(' · ');
}

export function durationLabel(info: VideoInfo): string {
  return info.playlist ? `${info.playlist.count} Videos` : fmtDuration(info.duration);
}
