import { sgr } from './color.ts';
import { mix } from './theme.ts';
import { charWidth } from './width.ts';

export const BOLD = 1;
export const DIM = 2;
export const ITALIC = 4;
export const UNDERLINE = 8;

/**
 * A cell grid. Every layer of the UI draws into this, which keeps clipping,
 * wide characters and background painting consistent across all views.
 */
export class Screen {
  readonly cols: number;
  readonly rows: number;

  private ch: string[];
  private fg: Int32Array;
  private bg: Int32Array;
  private at: Uint8Array;
  private defFg: number;
  private defBg: number;

  constructor(cols: number, rows: number, fg: number, bg: number) {
    this.cols = cols;
    this.rows = rows;
    this.defFg = fg;
    this.defBg = bg;
    const n = Math.max(1, cols * rows);
    this.ch = new Array(n).fill(' ');
    this.fg = new Int32Array(n).fill(fg);
    this.bg = new Int32Array(n).fill(bg);
    this.at = new Uint8Array(n);
  }

  clear(fg = this.defFg, bg = this.defBg): void {
    this.ch.fill(' ');
    this.fg.fill(fg);
    this.bg.fill(bg);
    this.at.fill(0);
  }

  put(x: number, y: number, ch: string, fg: number, bg: number, attrs = 0): void {
    if (x < 0 || x >= this.cols || y < 0 || y >= this.rows) return;
    const i = y * this.cols + x;
    this.ch[i] = ch;
    this.fg[i] = fg;
    this.bg[i] = bg;
    this.at[i] = attrs;
  }

  /** Draw plain text; returns the x position after the last glyph. */
  text(x: number, y: number, s: string, fg: number, bg: number, attrs = 0): number {
    if (y < 0 || y >= this.rows) return x;
    let cx = x;
    for (const ch of s) {
      const w = charWidth(ch.codePointAt(0) ?? 32);
      if (w === 0) continue;
      if (cx + w > this.cols) break;
      if (cx >= 0) {
        this.put(cx, y, ch, fg, bg, attrs);
        if (w === 2 && cx + 1 < this.cols) {
          const i = y * this.cols + cx + 1;
          this.ch[i] = '';
          this.fg[i] = fg;
          this.bg[i] = bg;
          this.at[i] = attrs;
        }
      }
      cx += w;
    }
    return cx;
  }

  fill(x: number, y: number, w: number, ch: string, fg: number, bg: number, attrs = 0): void {
    for (let i = 0; i < w; i++) this.put(x + i, y, ch, fg, bg, attrs);
  }

  fillRect(x: number, y: number, w: number, h: number, ch: string, fg: number, bg: number, attrs = 0): void {
    for (let yy = 0; yy < h; yy++) this.fill(x, y + yy, w, ch, fg, bg, attrs);
  }

  /**
   * Soft diagonal wash-in: blends every cell in rows [y0, y1) towards `bg` by
   * (1 - alpha), staggered slightly so the content fades in instead of popping.
   */
  fadeIn(y0: number, y1: number, alpha: number, bg: number): void {
    if (alpha >= 1) return;
    const top = Math.max(0, y0);
    const bottom = Math.min(this.rows, y1);
    const h = Math.max(1, bottom - top);
    const rowStagger = 0.4;
    const colStagger = 0.16;
    const span = 1 - rowStagger - colStagger;
    const a = Math.max(0, alpha);
    for (let y = top; y < bottom; y++) {
      const rowStart = ((y - top) / h) * rowStagger;
      const base = y * this.cols;
      for (let x = 0; x < this.cols; x++) {
        const start = rowStart + (x / this.cols) * colStagger;
        const p = Math.min(1, Math.max(0, (a - start) / span));
        if (p >= 1) continue;
        const i = base + x;
        this.fg[i] = mix(this.fg[i]!, bg, 1 - p);
        this.bg[i] = mix(this.bg[i]!, bg, 1 - p);
      }
    }
  }

  box(
    x: number,
    y: number,
    w: number,
    h: number,
    fg: number,
    bg: number,
    title?: string,
    titleFg?: number,
    titleBg?: number,
  ): void {
    if (w < 2 || h < 2) return;
    this.fill(x + 1, y, w - 2, '─', fg, bg);
    this.fill(x + 1, y + h - 1, w - 2, '─', fg, bg);
    for (let yy = y + 1; yy < y + h - 1; yy++) {
      this.put(x, yy, '│', fg, bg);
      this.put(x + w - 1, yy, '│', fg, bg);
    }
    this.put(x, y, '╭', fg, bg);
    this.put(x + w - 1, y, '╮', fg, bg);
    this.put(x, y + h - 1, '╰', fg, bg);
    this.put(x + w - 1, y + h - 1, '╯', fg, bg);
    if (title) this.text(x + 2, y, ` ${title} `, titleFg ?? fg, titleBg ?? bg);
  }

  /** Serialize to rows of terminal output. Rows are exactly `cols` cells wide. */
  lines(): string[] {
    const out: string[] = new Array(this.rows);
    for (let y = 0; y < this.rows; y++) {
      let out_row = '';
      let curFg = -1;
      let curBg = -1;
      let curAt = -1;
      const base = y * this.cols;
      for (let x = 0; x < this.cols; x++) {
        const i = base + x;
        const c = this.ch[i]!;
        if (c === '') continue;
        const f = this.fg[i]!;
        const b = this.bg[i]!;
        const a = this.at[i]!;
        if (f !== curFg || b !== curBg || a !== curAt) {
          out_row += sgr(f, b, a);
          curFg = f;
          curBg = b;
          curAt = a;
        }
        out_row += c;
      }
      out[y] = out_row + '\x1b[0m';
    }
    return out;
  }
}
