import { textWidth } from './width.ts';

export function de(value: number, digits = 1): string {
  return value.toFixed(digits).replace('.', ',');
}

export function fmtBytes(bytes?: number): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const digits = i === 0 ? 0 : v >= 100 ? 0 : v >= 10 ? 1 : 2;
  return `${de(v, digits)} ${units[i]}`;
}

/** Parse yt-dlp style sizes such as "12.34MiB" or "845.20KiB/s" into bytes. */
export function parseSize(text?: string): number | undefined {
  if (!text) return undefined;
  const match = /(-?\d+(?:[.,]\d+)?)\s*([KMGTP]?)i?B/i.exec(text);
  if (!match) return undefined;
  const value = Number.parseFloat(match[1]!.replace(',', '.'));
  if (!Number.isFinite(value) || value < 0) return undefined;
  const unit = (match[2] ?? '').toUpperCase();
  const power = unit === 'K' ? 1 : unit === 'M' ? 2 : unit === 'G' ? 3 : unit === 'T' ? 4 : unit === 'P' ? 5 : 0;
  return value * 1024 ** power;
}

export function fmtRate(bytesPerSecond?: number): string {
  if (!bytesPerSecond || !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '—';
  return `${fmtBytes(bytesPerSecond)}/s`;
}

export function fmtBytesShort(bytes?: number): string {
  return bytes ? `~ ${fmtBytes(bytes)}` : 'Größe unbekannt';
}

export function fmtDuration(seconds?: number): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '—';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtViews(views: number): string {
  if (!Number.isFinite(views)) return '—';
  if (views >= 1e9) return `${de(views / 1e9, 1)} Mrd.`;
  if (views >= 1e6) return `${de(views / 1e6, 1)} Mio.`;
  if (views >= 1e3) return String(Math.round(views)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return String(views);
}

export function truncate(text: string, width: number): string {
  if (width <= 0) return '';
  if (textWidth(text) <= width) return text;
  let out = '';
  for (const ch of text) {
    if (textWidth(out + ch) > width - 1) break;
    out += ch;
  }
  return out + '…';
}

export function wrapText(text: string, width: number, maxLines = 3): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || width <= 2) return maxLines > 0 ? [''] : [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let cur = '';

  for (const word of words) {
    const candidate = cur ? `${cur} ${word}` : word;
    if (textWidth(candidate) <= width) {
      cur = candidate;
      continue;
    }
    if (cur) {
      lines.push(cur);
      cur = '';
      if (lines.length >= maxLines) break;
    }
    if (textWidth(word) > width) {
      let rest = word;
      while (rest && lines.length < maxLines) {
        let cut = '';
        for (const ch of rest) {
          if (textWidth(cut + ch) > width) break;
          cut += ch;
        }
        if (!cut) break;
        lines.push(cut);
        rest = rest.slice(cut.length);
      }
      cur = rest;
    } else {
      cur = word;
    }
    if (lines.length >= maxLines) break;
  }
  if (cur && lines.length < maxLines) lines.push(cur);

  const result = lines.slice(0, maxLines);
  if (result.length === maxLines) {
    const used = result.join(' ').trim();
    if (textWidth(used) < textWidth(clean)) {
      const last = result[result.length - 1] ?? '';
      if (last.endsWith('…')) return result;
      result[result.length - 1] = textWidth(last) + 1 <= width ? `${last}…` : truncate(last, width);
    }
  }
  return result;
}

export interface TextWindow {
  shown: string;
  caretCol: number;
}

/** Slice text so the caret stays visible inside `max` columns. */
export function windowText(text: string, caret: number, max: number): TextWindow {
  const cps = [...text];
  const widths = cps.map((ch) => textWidth(ch));
  let caretPx = 0;
  for (let i = 0; i < Math.min(caret, cps.length); i++) caretPx += widths[i]!;
  const total = widths.reduce((a, b) => a + b, 0);

  let start = 0;
  if (total > max) {
    start = Math.max(0, caretPx - max + 1);
    if (start + max > total) start = Math.max(0, total - max);
  }

  let px = 0;
  let col = 0;
  let shown = '';
  let caretCol = -1;

  for (let i = 0; i < cps.length; i++) {
    const w = widths[i]!;
    if (px < start) {
      px += w;
      continue;
    }
    if (col + w > max) break;
    if (i === caret) caretCol = col;
    shown += cps[i]!;
    col += w;
    px += w;
  }
  if (caret >= cps.length) caretCol = col;
  return { shown, caretCol: Math.max(0, caretCol) };
}
