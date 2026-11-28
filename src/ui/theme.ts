export interface Palette {
  bg: number;
  panel: number;
  elev: number;
  border: number;
  borderHi: number;
  text: number;
  muted: number;
  faint: number;
  blue: number;
  sky: number;
  violet: number;
  pink: number;
  mint: number;
  amber: number;
  red: number;
}

const BASE: Palette = {
  bg: 0x0a0f1a,
  panel: 0x0f1626,
  elev: 0x18233a,
  border: 0x1e2a42,
  borderHi: 0x33476b,
  text: 0xe8eefb,
  muted: 0x98a7c2,
  faint: 0x5d6b85,
  blue: 0x5aa9ff,
  sky: 0x67e8f9,
  violet: 0xa78bfa,
  pink: 0xf472b6,
  mint: 0x3ddc97,
  amber: 0xffc857,
  red: 0xff6b81,
};

export const C: Palette = { ...BASE };

/** Accent presets; "violett" is the original look. */
const ACCENTS: Record<string, Partial<Palette>> = {
  violett: {},
  mint: { blue: 0x4fd1c5, sky: 0x7dd3fc, violet: 0x34d399, pink: 0x5eead4, amber: 0xfbbf24 },
  amber: { blue: 0xfb923c, sky: 0xfde68a, violet: 0xf59e0b, pink: 0xfb7185, mint: 0x4ade80 },
  mono: {},
};

export type ThemeName = keyof typeof ACCENTS;

export function themeNames(): string[] {
  return Object.keys(ACCENTS);
}

export function isTheme(name: string | undefined): name is ThemeName {
  return Boolean(name && name in ACCENTS);
}

/** Grey ramp that keeps the contrast structure, used for NO_COLOR and the mono theme. */
function toMono(palette: Palette): Palette {
  const lum = (c: number): number =>
    0.2126 * ((c >> 16) & 0xff) + 0.7152 * ((c >> 8) & 0xff) + 0.0722 * (c & 0xff);
  const grey = (c: number, scale = 1): number => {
    const g = Math.max(0, Math.min(255, Math.round(lum(c) * scale)));
    return (g << 16) | (g << 8) | g;
  };
  return {
    bg: grey(palette.bg, 0.9),
    panel: grey(palette.panel, 0.95),
    elev: grey(palette.elev),
    border: grey(palette.border),
    borderHi: grey(palette.borderHi),
    text: grey(palette.text),
    muted: grey(palette.muted),
    faint: grey(palette.faint),
    blue: grey(palette.blue),
    sky: grey(palette.sky),
    violet: grey(palette.violet),
    pink: grey(palette.pink),
    mint: grey(palette.mint),
    amber: grey(palette.amber),
    red: grey(palette.red),
  };
}

/** Switch the global palette. Call once at startup, before anything renders. */
export function applyTheme(name: string, opts: { noColor?: boolean } = {}): void {
  const accent = ACCENTS[isTheme(name) ? name : 'violett'] ?? {};
  Object.assign(C, BASE, accent);
  if (name === 'mono' || opts.noColor) Object.assign(C, toMono(C));
  STOPS[0] = C.blue;
  STOPS[1] = C.violet;
  STOPS[2] = C.pink;
}

export const STOPS: number[] = [BASE.blue, BASE.violet, BASE.pink];

export function mix(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  return (
    (Math.round(ar + (br - ar) * k) << 16) |
    (Math.round(ag + (bg - ag) * k) << 8) |
    Math.round(ab + (bb - ab) * k)
  );
}

export function gradientAt(stops: number[], t: number): number {
  if (stops.length === 1) return stops[0]!;
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i]!, stops[i + 1]!, x - i);
}

export function dim(color: number, amount = 0.5): number {
  return mix(color, C.bg, amount);
}
