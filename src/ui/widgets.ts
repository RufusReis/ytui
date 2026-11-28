import { BOLD, type Screen } from './screen.ts';
import { C, STOPS, gradientAt, mix } from './theme.ts';
import { textWidth } from './width.ts';

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const BLOCKS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

export function spinner(frame: number): string {
  return SPINNER[Math.floor(frame / 2) % SPINNER.length]!;
}

export function blink(t: number): boolean {
  return Math.floor(t * 2) % 2 === 0;
}

/** Gradient text with a highlight sweeping across it. */
export function gradText(
  scr: Screen,
  x: number,
  y: number,
  text: string,
  stops: number[],
  phase: number,
  bg: number,
  attrs = 0,
): number {
  const cps = [...text];
  const n = Math.max(1, cps.length - 1);
  const sweep = (((phase * 0.55) % 1.6) - 0.3) * n;
  let cx = x;
  cps.forEach((ch, i) => {
    const base = gradientAt(stops, i / n);
    const glow = Math.max(0, 1 - Math.abs(i - sweep) / 4);
    scr.put(cx, y, ch, mix(base, 0xffffff, glow * 0.55), bg, attrs);
    cx += textWidth(ch);
  });
  return cx;
}

/** Per-character shimmer used for loading labels. */
export function shimmerText(
  scr: Screen,
  x: number,
  y: number,
  text: string,
  t: number,
  baseColor: number,
  hiColor: number,
): void {
  const sweep = ((t * 0.7) % 1.5) * (text.length + 8) - 4;
  [...text].forEach((ch, i) => {
    const glow = Math.max(0, 1 - Math.abs(i - sweep) / 4);
    scr.put(x + i, y, ch, mix(baseColor, hiColor, glow), C.bg);
  });
}

/** Thin animated divider. */
export function hairline(scr: Screen, y: number, t: number, x = 0, w = scr.cols): void {
  if (y < 0 || y >= scr.rows) return;
  const sweep = (((t * 0.18) % 1) * (w + 70)) - 35;
  for (let i = 0; i < w; i++) {
    const glow = Math.max(0, 1 - Math.abs(i - sweep) / 22);
    const base = mix(C.border, C.borderHi, 0.35);
    scr.put(x + i, y, '─', mix(base, mix(C.violet, C.blue, 0.4), glow * 0.9), C.bg);
  }
}

/** Keycap / badge chip. Returns the x position after the chip. */
export function chip(
  scr: Screen,
  x: number,
  y: number,
  label: string,
  fg: number,
  bg = C.elev,
  attrs = 0,
): number {
  scr.text(x, y, ` ${label} `, fg, bg, attrs);
  return x + textWidth(label) + 2;
}

export function drawChrome(
  scr: Screen,
  t: number,
  status: { text: string; color: number },
): void {
  const bg = C.bg;
  scr.text(2, 1, '◆', gradientAt(STOPS, (Math.sin(t * 0.9) + 1) / 2), bg);
  gradText(scr, 4, 1, 'ytui', STOPS, t, bg, BOLD);
  scr.text(9, 1, '·  youtube → lokal', C.faint, bg);

  const label = `● ${status.text}`;
  const w = textWidth(label) + 2;
  const x = scr.cols - 2 - w;
  if (x > 22) {
    const pulse = 0.75 + Math.sin(t * 4) * 0.25;
    chip(scr, x, 1, label, mix(status.color, 0xffffff, pulse * 0.25), C.elev, 0);
  }
  hairline(scr, 2, t);
}

export function drawFooter(
  scr: Screen,
  t: number,
  hints: Array<[string, string]>,
  note?: string,
): void {
  const y = scr.rows - 1;
  if (y < 4) return;
  hairline(scr, y - 1, t);
  let x = 2;
  for (const [key, label] of hints) {
    if (x + textWidth(key) + textWidth(label) + 4 > scr.cols) break;
    x = chip(scr, x, y, key, C.text, C.elev) + 1;
    x = scr.text(x, y, label, C.faint, C.bg) + 2;
  }
  if (note) {
    const nw = textWidth(note);
    const nx = scr.cols - 2 - nw;
    if (nx > x + 2) scr.text(nx, y, note, C.faint, C.bg);
  }
}

export function drawStepper(scr: Screen, x: number, y: number, active: number, t: number): number {
  const steps = ['Typ', 'Qualität', 'Start'];
  const nums = ['①', '②', '③'];
  let cx = x;
  steps.forEach((label, i) => {
    const done = i < active;
    const on = i === active;
    const color = done
      ? C.mint
      : on
        ? mix(C.blue, 0xffffff, 0.25 + Math.sin(t * 3) * 0.15)
        : C.faint;
    cx = scr.text(cx, y, nums[i]!, color, C.bg, BOLD);
    cx = scr.text(cx + 1, y, label, on ? C.text : done ? C.muted : C.faint, C.bg, on ? BOLD : 0);
    if (i < steps.length - 1) {
      cx = scr.text(cx + 2, y, '──', done ? mix(C.mint, C.border, 0.5) : C.border, C.bg) + 2;
    }
  });
  return cx;
}

const EIGHTHS = ['▏', '▎', '▍', '▌', '▋', '▊', '▉', '█'];
const CONFETTI = ['✦', '✧', '+', '*', '·', '˖'];

/** Stable pseudo random in 0..1 from an integer seed. */
function rand01(seed: number): number {
  const v = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * Framed gradient bar: sub-cell precision on the leading edge, a comet trail
 * behind it, a light band sweeping over the fill and a drifting dashed track.
 */
export function drawBar(
  scr: Screen,
  x: number,
  y: number,
  w: number,
  ratio: number,
  t: number,
  done = false,
): void {
  if (w < 4 || y < 0 || y >= scr.rows) return;
  const r = done ? 1 : Math.max(0, Math.min(1, ratio));
  const framed = w >= 14;
  const inner = framed ? w - 2 : w;
  const ox = framed ? x + 1 : x;
  const exact = r * inner;
  const whole = Math.floor(exact);
  const frac = exact - whole;
  const sweep = (((t * 0.42) % 1.35) - 0.18) * inner;
  const drift = ((t * 16) % (inner + 28)) - 14;

  for (let i = 0; i < inner; i++) {
    const p = inner > 1 ? i / (inner - 1) : 0;
    const glow = Math.max(0, 1 - Math.abs(i - sweep) / 7);
    if (i < whole) {
      const base = gradientAt(STOPS, p);
      const tail = Math.max(0, 1 - (whole - 1 - i) / 6);
      const col = mix(mix(base, 0xffffff, glow * 0.42 + tail * 0.3), C.mint, done ? 0.3 : 0);
      scr.put(ox + i, y, '█', col, C.bg);
    } else if (i === whole && frac > 0.04) {
      const idx = Math.max(0, Math.min(7, Math.floor(frac * 8)));
      scr.put(ox + i, y, EIGHTHS[idx]!, mix(gradientAt(STOPS, p), 0xffffff, 0.78), C.bg);
    } else {
      const wave = Math.max(0, 1 - Math.abs(i - drift) / 9);
      const ch = wave > 0.5 ? '·' : i % 2 === 0 ? '╌' : '┄';
      scr.put(ox + i, y, ch, mix(C.border, mix(C.blue, C.violet, 0.5), 0.1 + wave * 0.6), C.bg);
    }
  }

  if (framed) {
    const cap = done ? mix(C.borderHi, C.mint, 0.6) : C.borderHi;
    scr.put(x, y, '▐', cap, C.bg);
    scr.put(x + w - 1, y, '▕', cap, C.bg);
  }
}

/** Slim bar for the progress of a single stream inside an overall download. */
export function drawStreamBar(scr: Screen, x: number, y: number, w: number, ratio: number, t: number): void {
  if (w < 3 || y < 0 || y >= scr.rows) return;
  const r = Math.max(0, Math.min(1, ratio));
  const exact = r * w;
  const whole = Math.floor(exact);
  const frac = exact - whole;
  const sweep = ((t * 0.5) % 1) * w;
  for (let i = 0; i < w; i++) {
    const p = w > 1 ? i / (w - 1) : 0;
    if (i < whole) {
      const glow = Math.max(0, 1 - Math.abs(i - sweep) / 6);
      scr.put(x + i, y, '━', mix(C.bg, mix(gradientAt(STOPS, p), 0xffffff, glow * 0.5), 0.85), C.bg);
    } else if (i === whole && frac > 0.04) {
      const idx = Math.max(0, Math.min(7, Math.floor(frac * 8)));
      scr.put(x + i, y, EIGHTHS[idx]!, C.muted, C.bg);
    } else {
      scr.put(x + i, y, '┄', C.border, C.bg);
    }
  }
}

/**
 * Grid of blocks that flicker like a data matrix: per-cell noise, a slow wave
 * through the rows and a bright scan column sweeping across.
 */
export function drawMatrix(scr: Screen, x: number, y: number, w: number, h: number, t: number): void {
  if (w < 4 || h < 2) return;
  const slow = Math.floor(t * 1.7);
  const fast = Math.floor(t * 7);
  const scanX = ((t * 9) % (w + 18)) - 9;

  for (let iy = 0; iy < h; iy++) {
    for (let ix = 0; ix < w; ix++) {
      const px = x + ix;
      const py = y + iy;
      if (py < 0 || py >= scr.rows || px < 0 || px >= scr.cols) continue;

      // A slow per-cell level so blocks stay on for a moment, plus fast glints.
      const level = rand01(ix * 3.71 + iy * 11.93 + slow * 5.11);
      const noise = rand01(ix * 7.13 + iy * 31.7 + fast * 1.37);
      const wave = 0.5 + 0.5 * Math.sin((ix / w) * Math.PI * 3.2 + iy * 0.7 - t * 2.4);
      const scan = Math.max(0, 1 - Math.abs(ix - scanX) / 4);
      const v = level * 0.5 + noise * 0.22 + wave * 0.24 + scan * 0.38;

      if (v < 0.3) {
        // Faint lattice so the field reads as a grid even in quiet rows.
        scr.put(px, py, '·', mix(C.bg, C.borderHi, 0.4), C.bg);
        continue;
      }

      const ch = v > 0.95 ? '█' : v > 0.78 ? '▓' : v > 0.6 ? '▒' : v > 0.44 ? '░' : '·';
      const base = gradientAt(STOPS, ix / Math.max(1, w - 1));
      let col = mix(C.bg, base, 0.35 + v * 0.65);
      // The scan head glints white on the brightest cells.
      if (scan > 0.6 && noise > 0.55) col = mix(col, 0xffffff, 0.5);
      scr.put(px, py, ch, col, C.bg);
    }
  }
}

/** ASCII confetti burst that fades out after a finished download. */
export function drawConfetti(
  scr: Screen,
  cx: number,
  cy: number,
  age: number,
  spread: number,
  fall: number,
  avoid?: { x: number; y: number; w: number; h: number },
): void {
  const LIFE = 1.5;
  if (age < 0 || age >= LIFE) return;
  const p = age / LIFE;
  const palette = [C.mint, C.sky, C.amber, C.violet, C.pink];
  for (let i = 0; i < 36; i++) {
    const a = rand01(i * 3.17) * Math.PI * 2;
    const speed = 5 + rand01(i * 7.31) * 13;
    const vx = Math.cos(a) * speed * (spread / 46);
    const vy = -Math.abs(Math.sin(a)) * speed;
    const px = Math.round(cx + vx * age);
    const py = Math.round(cy + vy * age + 26 * age * age * (fall / 20));
    if (px < 1 || px >= scr.cols - 1 || py < 2 || py >= scr.rows - 2) continue;
    if (avoid && px >= avoid.x && px < avoid.x + avoid.w && py >= avoid.y && py < avoid.y + avoid.h) continue;
    const ch = CONFETTI[Math.floor(rand01(i * 11.7) * CONFETTI.length)]!;
    scr.put(px, py, ch, mix(C.bg, palette[i % palette.length]!, (1 - p) * 0.95), C.bg);
  }
}

/** A light travelling along the top border of a box. */
export function boxShine(scr: Screen, x: number, y: number, w: number, t: number, color: number): void {
  if (y < 0 || y >= scr.rows) return;
  const sweep = (((t * 0.65) % 1.4) - 0.2) * w;
  for (let i = 1; i < w - 1; i++) {
    const glow = Math.max(0, 1 - Math.abs(i - sweep) / 8);
    if (glow < 0.03) continue;
    scr.put(x + i, y, '─', mix(color, 0xffffff, glow * 0.9), C.bg);
  }
}

/** Two layered sine waves for the idle screen. */
export function drawWave(scr: Screen, x: number, y: number, w: number, t: number): void {
  for (let i = 0; i < w; i++) {
    const p = i / Math.max(1, w - 1);
    const edge = Math.min(1, Math.min(i, w - 1 - i) / 12);

    const a = Math.sin(p * Math.PI * 3 + t * 1.9);
    const b = Math.sin(p * Math.PI * 5 - t * 1.3) * 0.5;
    const v = (a + b) / 1.5;
    const idx = Math.min(7, Math.max(0, Math.round(((v + 1) / 2) * 7)));
    const col = gradientAt(STOPS, p * 0.9 + Math.sin(t * 0.4) * 0.12);
    scr.put(x + i, y, BLOCKS[idx]!, mix(C.bg, col, 0.18 + edge * 0.75), C.bg);
  }

  if (y > 1) {
    for (let i = 0; i < w; i += 2) {
      const p = i / Math.max(1, w - 1);
      const edge = Math.min(1, Math.min(i, w - 1 - i) / 16);
      const v = Math.sin(p * Math.PI * 2 - t * 1.1 + 1.2);
      const idx = Math.min(7, Math.max(0, Math.round(((v + 1) / 2) * 4)));
      const col = gradientAt(STOPS, p * 0.6);
      scr.put(x + i, y - 1, BLOCKS[idx]!, mix(C.bg, col, 0.1 + edge * 0.28), C.bg);
    }
  }
}

/** Small bar sparkline of recent download rates. */
export function drawSparkline(
  scr: Screen,
  x: number,
  y: number,
  w: number,
  values: number[],
  max: number,
): void {
  if (w <= 0 || y < 0 || y >= scr.rows) return;
  const samples = values.slice(-w);
  const peak = Math.max(max, 1);
  const offset = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(0, Math.min(1, samples[i]! / peak));
    const idx = Math.max(0, Math.min(7, Math.round(v * 7)));
    const p = w > 1 ? i / (w - 1) : 0;
    scr.put(x + offset + i, y, BLOCKS[idx]!, mix(C.bg, gradientAt(STOPS, p), 0.35 + v * 0.5), C.bg);
  }
}

/** Animated equalizer used while downloading. */
export function drawMeter(scr: Screen, x: number, y: number, w: number, t: number, active: boolean): void {
  for (let i = 0; i < w; i++) {
    const p = w > 1 ? i / (w - 1) : 0;
    const v = active
      ? (Math.sin(t * 5.2 + i * 0.85) + Math.sin(t * 2.7 + i * 1.7)) / 4 + 0.5
      : 0.12;
    const idx = Math.max(0, Math.min(7, Math.round(v * 7)));
    scr.put(x + i, y, BLOCKS[idx]!, mix(C.bg, gradientAt(STOPS, p), active ? 0.5 : 0.2), C.bg);
  }
}

export function sparkles(
  scr: Screen,
  cx: number,
  cy: number,
  t: number,
  radius = 6,
  count = 12,
  avoid?: { x: number; y: number; w: number; h: number },
): void {
  for (let i = 0; i < count; i++) {
    const seed = i * 12.9898;
    const angle = ((Math.sin(seed) + 1) / 2) * Math.PI * 2;
    const speed = 1 + ((Math.sin(seed * 3.7) + 1) / 2) * 1.6;
    const life = (t * speed + ((Math.sin(seed * 7.1) + 1) / 2)) % 1;
    const r = 2 + life * radius;
    const x = Math.round(cx + Math.cos(angle) * r * 2.6);
    const y = Math.round(cy + Math.sin(angle) * r * 0.55);
    if (avoid && x >= avoid.x && x < avoid.x + avoid.w && y >= avoid.y && y < avoid.y + avoid.h) continue;
    const col = mix(C.amber, C.pink, (i % 4) / 3);
    scr.put(x, y, i % 3 === 0 ? '✧' : '✦', mix(C.bg, col, (1 - life) * 0.85), C.bg);
  }
}

export function centerText(scr: Screen, y: number, text: string, fg: number, attrs = 0): void {
  scr.text(Math.max(1, Math.floor((scr.cols - textWidth(text)) / 2)), y, text, fg, C.bg, attrs);
}
