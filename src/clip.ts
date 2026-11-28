export interface ClipRange {
  /** Seconds from the start of the video. */
  start: number;
  /** Seconds from the start of the video; always greater than `start`. */
  end: number;
}

/** Parse "90", "1:30", "0,5:10" or "1:02:03" into seconds. */
export function parseTime(raw: string): number | null {
  const text = raw.trim().replace(',', '.').replace(/\s+/g, '');
  if (!text) return null;
  const parts = text.split(':');
  if (parts.length > 3) return null;
  let total = 0;
  for (const part of parts) {
    if (!/^\d{1,3}(\.\d+)?$/.test(part)) return null;
    total = total * 60 + Number.parseFloat(part);
  }
  return Number.isFinite(total) ? total : null;
}

/** Seconds to "1:02:03" / "2:03" — same shape terminal users expect. */
export function fmtTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}

export function clipLength(clip: ClipRange): number {
  return Math.max(0, clip.end - clip.start);
}

export function clipLabel(clip: ClipRange): string {
  return `${fmtTime(clip.start)} – ${fmtTime(clip.end)}  ·  ${fmtTime(clipLength(clip))}`;
}

/** yt-dlp `--download-sections` value, e.g. "*00:00:30-00:01:00". */
export function clipSection(clip: ClipRange): string {
  const stamp = (value: number): string => {
    const total = Math.max(0, Math.round(value));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };
  return `*${stamp(clip.start)}-${stamp(clip.end)}`;
}

/** File name fragment so a cut never overwrites the full download. */
export function clipSlug(clip: ClipRange): string {
  const part = (value: number): string => {
    const total = Math.max(0, Math.round(value));
    return `${Math.floor(total / 60)}m${String(total % 60).padStart(2, '0')}s`;
  };
  return `clip ${part(clip.start)}-${part(clip.end)}`;
}

export type ClipParse =
  | { ok: true; clip: ClipRange }
  | { ok: false; message: string };

/** Validate the two text fields from the confirm screen. */
export function buildClip(startText: string, endText: string, duration?: number): ClipParse {
  const start = parseTime(startText);
  const end = parseTime(endText);
  if (start == null) return { ok: false, message: 'Startzeit nicht lesbar (z. B. 0:30)' };
  if (end == null) return { ok: false, message: 'Endzeit nicht lesbar (z. B. 1:00)' };
  if (end <= start) return { ok: false, message: 'Das Ende muss nach dem Start liegen' };
  if (duration && start >= duration) {
    return { ok: false, message: 'Der Start liegt hinter dem Videoende' };
  }
  const capped = duration ? Math.min(end, duration) : end;
  if (capped - start < 1) return { ok: false, message: 'Der Ausschnitt ist zu kurz' };
  return { ok: true, clip: { start, end: capped } };
}
