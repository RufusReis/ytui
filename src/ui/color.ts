const TRUE_COLOR = detectTrueColor();

function detectTrueColor(): boolean {
  const ct = (process.env.COLORTERM ?? '').toLowerCase();
  if (ct.includes('truecolor') || ct.includes('24bit')) return true;
  const program = (process.env.TERM_PROGRAM ?? '').toLowerCase();
  if (/iterm|wezterm|ghostty|kitty|vscode|hyper|tabby|warp|vscodium/.test(program)) return true;
  if ((process.env.TERM ?? '').toLowerCase().includes('direct')) return true;
  return false;
}

const cubeLevels = [0, 95, 135, 175, 215, 255];

function to256(hex: number): number {
  const r = (hex >> 16) & 0xff;
  const g = (hex >> 8) & 0xff;
  const b = hex & 0xff;

  const nearest = (v: number): number => {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < 6; i++) {
      const d = Math.abs(cubeLevels[i]! - v);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  };

  const ri = nearest(r);
  const gi = nearest(g);
  const bi = nearest(b);
  const cubeR = cubeLevels[ri]!;
  const cubeG = cubeLevels[gi]!;
  const cubeB = cubeLevels[bi]!;
  const cubeDist = (cubeR - r) ** 2 + (cubeG - g) ** 2 + (cubeB - b) ** 2;

  // Greyscale ramp (232..255) is often a closer match than the cube.
  const avg = Math.round((r + g + b) / 3);
  const greyIdx = Math.max(0, Math.min(23, Math.round(((avg - 8) / 247) * 23)));
  const grey = 8 + greyIdx * 10;
  const greyDist = (grey - r) ** 2 + (grey - g) ** 2 + (grey - b) ** 2;

  if (greyDist < cubeDist) return 232 + greyIdx;
  return 16 + 36 * ri + 6 * gi + bi;
}

const fgCache = new Map<number, string>();
const bgCache = new Map<number, string>();

function fgParam(hex: number): string {
  let v = fgCache.get(hex);
  if (!v) {
    v = TRUE_COLOR
      ? `38;2;${(hex >> 16) & 0xff};${(hex >> 8) & 0xff};${hex & 0xff}`
      : `38;5;${to256(hex)}`;
    fgCache.set(hex, v);
  }
  return v;
}

function bgParam(hex: number): string {
  let v = bgCache.get(hex);
  if (!v) {
    v = TRUE_COLOR
      ? `48;2;${(hex >> 16) & 0xff};${(hex >> 8) & 0xff};${hex & 0xff}`
      : `48;5;${to256(hex)}`;
    bgCache.set(hex, v);
  }
  return v;
}

/** Build an SGR sequence for a foreground/background/attribute combination. */
export function sgr(fg: number, bg: number, attrs: number): string {
  let s = '\x1b[0';
  if (attrs & 1) s += ';1';
  if (attrs & 2) s += ';2';
  if (attrs & 4) s += ';3';
  if (attrs & 8) s += ';4';
  s += ';' + fgParam(fg);
  s += ';' + bgParam(bg);
  return s + 'm';
}
