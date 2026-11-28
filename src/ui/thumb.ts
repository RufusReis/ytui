import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Screen } from './screen.ts';
import { C } from './theme.ts';

export interface Thumb {
  /** Width in terminal cells (= pixels per row). */
  w: number;
  /** Height in terminal cells; the buffer holds two pixels per cell. */
  h: number;
  /** `w * h * 2 * 3` bytes of RGB data, row major. */
  rgb: Buffer;
}

const cache = new Map<string, Thumb | null>();
const inflight = new Map<string, Promise<Thumb | null>>();

function key(url: string, w: number, h: number): string {
  return `${url}|${w}x${h}`;
}

/** Already rendered thumbnail (no await) — used by the render loop. */
export function thumbOf(url: string | undefined, w: number, h: number): Thumb | null {
  if (!url) return null;
  return cache.get(key(url, w, h)) ?? null;
}

/**
 * Turn a video thumbnail into a block graphic sized `w` columns by `h` rows.
 * ffmpeg does the decoding (it is already a dependency for merging), so the
 * project stays free of image libraries.
 */
export function loadThumb(url: string | undefined, w: number, h: number): Promise<Thumb | null> {
  if (!url || w < 4 || h < 2) return Promise.resolve(null);
  const id = key(url, w, h);
  if (cache.has(id)) return Promise.resolve(cache.get(id) ?? null);
  const running = inflight.get(id);
  if (running) return running;

  const job = render(url, w, h)
    .catch(() => null)
    .then((thumb) => {
      cache.set(id, thumb);
      inflight.delete(id);
      return thumb;
    });
  inflight.set(id, job);
  return job;
}

async function render(url: string, w: number, h: number): Promise<Thumb | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!bytes.length) return null;

  const dir = mkdtempSync(join(tmpdir(), 'ytui-thumb-'));
  const file = join(dir, 'thumb');
  try {
    writeFileSync(file, bytes);
    return await toRgb(file, w, h);
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Temp cleanup is best effort.
    }
  }
}

function toRgb(file: string, w: number, h: number): Promise<Thumb | null> {
  // Render at 2x and box-filter down, which keeps edges readable at this size.
  const sw = w * 2;
  const sh = h * 4;
  const filter =
    `scale=${sw}:${sh}:force_original_aspect_ratio=decrease,` +
    `pad=${sw}:${sh}:(ow-iw)/2:(oh-ih)/2:color=0x0a0f1a`;

  return new Promise((resolve) => {
    const child = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vf', filter, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', () => resolve(null));
    child.on('close', (code) => {
      const raw = Buffer.concat(chunks);
      if (code !== 0 || raw.length !== sw * sh * 3) return resolve(null);
      // One cell carries two stacked pixels, hence `h * 2` rows of pixels.
      resolve({ w, h, rgb: downsample(raw, sw, sh, w, h * 2) });
    });
  });
}

function downsample(src: Buffer, sw: number, sh: number, w: number, h: number): Buffer {
  const out = Buffer.alloc(w * h * 3);
  const fx = sw / w;
  const fy = sh / h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      const x0 = Math.floor(x * fx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx));
      const y0 = Math.floor(y * fy);
      const y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
      for (let sy = y0; sy < Math.min(y1, sh); sy++) {
        for (let sx = x0; sx < Math.min(x1, sw); sx++) {
          const i = (sy * sw + sx) * 3;
          r += src[i]!;
          g += src[i + 1]!;
          b += src[i + 2]!;
          n++;
        }
      }
      const o = (y * w + x) * 3;
      if (n === 0) continue;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
    }
  }
  return out;
}

function pixel(thumb: Thumb, x: number, y: number): number {
  const i = (y * thumb.w + x) * 3;
  if (i < 0 || i + 2 >= thumb.rgb.length) return C.bg;
  return (thumb.rgb[i]! << 16) | (thumb.rgb[i + 1]! << 8) | thumb.rgb[i + 2]!;
}

/** Size of the thumbnail preview in the search result list. */
export const SEARCH_THUMB_W = 48;
export const SEARCH_THUMB_H = 12;

/** Draw with half blocks: one cell carries the top and bottom pixel. */
export function drawThumb(scr: Screen, x: number, y: number, thumb: Thumb): void {
  for (let row = 0; row < thumb.h; row++) {
    for (let col = 0; col < thumb.w; col++) {
      const top = pixel(thumb, col, row * 2);
      const bottom = pixel(thumb, col, row * 2 + 1);
      scr.put(x + col, y + row, '▀', top, bottom);
    }
  }
}
