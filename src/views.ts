import { homedir } from 'node:os';
import { basename } from 'node:path';
import { BOLD, type Screen } from './ui/screen.ts';
import { C, STOPS, mix } from './ui/theme.ts';
import { textWidth } from './ui/width.ts';
import {
  fmtBytes,
  fmtClock,
  fmtDuration,
  fmtViews,
  parseSize,
  truncate,
  windowText,
  wrapText,
} from './ui/format.ts';
import { clipLabel, clipLength, fmtTime, parseTime } from './clip.ts';
import { SEARCH_THUMB_H, SEARCH_THUMB_W, drawThumb, thumbOf } from './ui/thumb.ts';
import {
  blink,
  boxShine,
  centerText,
  chip,
  drawBar,
  drawChrome,
  drawConfetti,
  drawFooter,
  drawMatrix,
  drawMeter,
  drawSparkline,
  drawStepper,
  drawStreamBar,
  drawWave,
  gradText,
  shimmerText,
  sparkles,
  spinner,
} from './ui/widgets.ts';
import { kindDescription, kindLabel, type QualityChoice } from './options.ts';
import type { AppState, DownloadView, ViewCtx } from './state.ts';
import type { SearchEntry, VideoInfo } from './ytdlp.ts';

interface OptionItem {
  title: string;
  note?: string;
  disabled?: boolean;
}

function column(scr: Screen, max = 96): { x: number; w: number } {
  const w = Math.max(30, Math.min(scr.cols - 8, max));
  return { x: Math.floor((scr.cols - w) / 2), w };
}

function status(state: AppState): { text: string; color: number } {
  switch (state.phase) {
    case 'home':
      return { text: 'bereit', color: C.mint };
    case 'loading':
      return { text: 'lädt infos', color: C.blue };
    case 'search':
      return { text: 'sucht', color: C.sky };
    case 'results':
      return { text: `${state.search?.entries.length ?? 0} treffer`, color: C.violet };
    case 'kind':
    case 'quality':
    case 'confirm':
      return { text: 'auswahl', color: C.violet };
    case 'download':
      return { text: `${Math.round(state.download?.percent ?? 0)} %`, color: C.blue };
    case 'done':
      return { text: 'fertig', color: C.mint };
    case 'error':
      return { text: 'fehler', color: C.red };
    case 'queue':
      return { text: `${state.queue.length} wartend`, color: C.violet };
  }
}

function footerHints(state: AppState): Array<[string, string]> {
  switch (state.phase) {
    case 'home':
      return [
        ['↵', 'laden'],
        ['esc', 'leeren'],
        ['^C', 'beenden'],
      ];
    case 'loading':
      return [
        ['esc', 'abbrechen'],
        ['q', 'beenden'],
      ];
    case 'search':
      return [
        ['esc', 'abbrechen'],
        ['q', 'beenden'],
      ];
    case 'results':
      return [
        ['↑↓', 'wählen'],
        ['␣', 'einreihen'],
        ['↵', 'öffnen'],
        ['m', 'mehr'],
        ['esc', 'neu suchen'],
        ['w', 'Warteschlange'],
      ];
    case 'kind':
      return [
        ['←→', 'wählen'],
        ['␣', 'einreihen'],
        ['↵', 'weiter'],
        ['esc', 'zurück'],
      ];
    case 'quality':
      return [
        ['←→', 'wählen'],
        ['␣', 'einreihen'],
        ['↵', 'weiter'],
        ['esc', 'zurück'],
      ];
    case 'confirm':
      if (state.clipDraft.field) {
        return [
          ['↵', 'übernehmen'],
          ['esc', 'abbrechen'],
        ];
      }
      return [
        ['↵', 'starten'],
        ['␣', 'einreihen'],
        ['k', 'Cookies'],
        ['u', 'Untertitel'],
        ['b', 'SponsorBlock'],
        ['esc', 'zurück'],
      ];
    case 'download':
      return state.download?.cancelAsk
        ? [
            ['↵', 'abbrechen'],
            ['esc', 'weiter'],
          ]
        : [
            ['esc', 'abbrechen'],
            ['q', 'beenden'],
          ];
    case 'done':
      return [
        ['␣', 'abspielen'],
        ['f', 'Finder'],
        ['y', 'Pfad'],
        ['↵', 'weiter'],
        ['q', 'beenden'],
        ['w', 'Warteschlange'],
      ];
    case 'error':
      return [
        ['r', 'erneut'],
        ['k', 'Cookies'],
        ['esc', 'zurück'],
        ['w', 'Warteschlange'],
      ];
    case 'queue':
      return [
        ['↵', 'starten'],
        ['↑↓', 'wählen'],
        ['x', 'entfernen'],
        ['esc', 'zurück'],
      ];
  }
}

function footerNote(state: AppState): string | undefined {
  const bits: string[] = [];
  if (state.queue.length) bits.push(`+${state.queue.length} Warteschlange`);
  if (state.settings.cookies) bits.push(`Cookies ${state.settings.cookies}`);
  if (state.deps.ytdlp) bits.push(`yt-dlp ${state.deps.ytdlp}`);
  if (state.deps.ffmpeg) bits.push(`ffmpeg ${state.deps.ffmpeg}`);
  else bits.push('ffmpeg fehlt');
  return bits.join('  ·  ');
}

export function drawApp(ctx: ViewCtx): void {
  const { scr, state } = ctx;
  scr.clear();

  if (scr.cols < 46 || scr.rows < 16) {
    centerText(scr, Math.floor(scr.rows / 2) - 1, 'Terminal zu klein', C.amber, BOLD);
    centerText(scr, Math.floor(scr.rows / 2) + 1, `${scr.cols}×${scr.rows} · mindestens 46×16 nötig`, C.faint);
    return;
  }

  if (!state.bootDone) {
    drawBoot(ctx);
    return;
  }

  drawChrome(scr, ctx.t, status(state));

  switch (state.phase) {
    case 'home':
      drawHome(ctx);
      break;
    case 'loading':
      drawLoading(ctx);
      break;
    case 'search':
      drawSearch(ctx);
      break;
    case 'results':
      drawResults(ctx);
      break;
    case 'kind':
      drawKind(ctx);
      break;
    case 'quality':
      drawQuality(ctx);
      break;
    case 'confirm':
      drawConfirm(ctx);
      break;
    case 'download':
      drawDownload(ctx);
      break;
    case 'done':
      drawDone(ctx);
      break;
    case 'error':
      drawError(ctx);
      break;
    case 'queue':
      drawQueue(ctx);
      break;
  }

  // Every phase washes in instead of popping onto the screen.
  const progress = screenProgress(state);
  if (progress < 1 && state.settings.animations) scr.fadeIn(3, scr.rows - 2, progress, C.bg);

  drawFooter(scr, ctx.t, footerHints(state), footerNote(state));

  if (state.toast) drawToast(ctx);
}

const TRANSITION_MS = 280;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/** Ease-out progress of the current screen transition, 0..1. */
function screenProgress(state: AppState): number {
  const p = clamp01((Date.now() - state.phaseAt) / TRANSITION_MS);
  return 1 - (1 - p) ** 3;
}

export const BOOT_MS = 950;

/** Stable 0..1 value per index, so the sparkle field does not flicker each frame. */
function hash01(i: number): number {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Sub-second intro: the wordmark drops in over a filling rail, then hands over to the UI. */
function drawBoot(ctx: ViewCtx): void {
  const { scr, state } = ctx;
  const elapsed = Date.now() - state.bootAt;
  const p = clamp01(elapsed / BOOT_MS);
  // Everything dims out over the last fifth of a second.
  const fade = p < 0.8 ? 1 : 1 - clamp01((p - 0.8) / 0.2);

  scr.clear();

  const midX = Math.floor(scr.cols / 2);
  const baseY = Math.floor(scr.rows / 2);

  // Sparkle field drifting behind the wordmark.
  const cells = Math.floor((scr.cols * scr.rows) / 90);
  for (let i = 0; i < cells; i++) {
    const x = Math.floor(hash01(i) * scr.cols);
    const y = Math.floor(hash01(i + 37) * scr.rows);
    if (Math.abs(y - baseY) < 4 && Math.abs(x - midX) < 17) continue;
    const twinkle = 0.5 + 0.5 * Math.sin(elapsed / 110 + i * 1.7);
    const a = (0.08 + 0.3 * twinkle) * fade;
    const glow = i % 4 === 0 ? C.blue : C.violet;
    scr.put(x, y, twinkle > 0.8 ? '░' : '·', mix(C.bg, glow, a), C.bg);
  }

  // Wordmark: each letter drops in and settles.
  const label = 'ytui';
  const wordX = midX - 3;
  for (let i = 0; i < label.length; i++) {
    const k = clamp01((elapsed - 40 - i * 65) / 240);
    if (k <= 0) continue;
    const ease = 1 - (1 - k) ** 3;
    const y = baseY - Math.round((1 - ease) * 3);
    const color = mix(C.bg, mix(C.violet, 0xffffff, ease * 0.55), ease * fade);
    scr.text(wordX + i * 2, y, label[i]!, color, C.bg, BOLD);
  }

  // Mark spins in front of the word.
  const markK = clamp01((elapsed - 10) / 300);
  if (markK > 0) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed / 90);
    scr.text(wordX - 3, baseY, '◆', mix(C.bg, mix(C.violet, C.blue, pulse), markK * fade), C.bg, BOLD);
  }

  // Rail fills with a comet head while the rest of the app wakes up.
  const railW = Math.min(23, scr.cols - 10);
  const railX = midX - Math.floor(railW / 2);
  const railY = baseY + 2;
  const fill = clamp01((elapsed - 150) / 560);
  const head = Math.round(fill * railW);
  for (let x = 0; x < railW; x++) {
    if (x < head) {
      const lead = head - 1 - x;
      const color = lead < 2 ? mix(C.blue, 0xffffff, 0.5) : mix(C.violet, C.blue, x / railW);
      scr.put(railX + x, railY, lead < 2 ? '━' : '─', mix(C.bg, color, fade), C.bg);
    } else {
      scr.put(railX + x, railY, '┄', mix(C.bg, C.border, 0.8 * fade), C.bg);
    }
  }

  const sub = 'youtube → lokal';
  const subK = clamp01((elapsed - 520) / 260) * fade;
  if (subK > 0) {
    scr.text(midX - Math.floor(textWidth(sub) / 2), railY + 2, sub, mix(C.bg, C.faint, subK), C.bg);
  }
}

/** Toast pops in from below and fades out just before it expires. */
function drawToast(ctx: ViewCtx): void {
  const { scr, state } = ctx;
  const toast = state.toast;
  if (!toast) return;

  const now = Date.now();
  const inP = 1 - (1 - clamp01((now - toast.at) / 170)) ** 3;
  const outP = clamp01((toast.until - now) / 240);
  const a = Math.max(0, Math.min(inP, outP));

  const w = textWidth(toast.text) + 6;
  const x = Math.max(2, Math.floor((scr.cols - w) / 2));
  const y = scr.rows - 4 + Math.round((1 - inP) * 2);
  const bg = mix(C.bg, C.elev, a);
  scr.fill(x, y, w, ' ', mix(C.bg, C.text, a), bg);
  scr.text(x + 2, y, toast.text, mix(C.bg, toast.color, a), bg, BOLD);
}

function drawHome(ctx: ViewCtx): void {
  const { scr, state, t } = ctx;
  const top = 3;
  const bottom = scr.rows - 3;
  const { x: fx, w: fieldW } = column(scr, 74);
  const blockH = 8;
  const by = top + Math.max(0, Math.floor((bottom - top + 1 - blockH) / 2));

  centerText(scr, by, 'Was möchtest du herunterladen?', C.text, BOLD);
  centerText(scr, by + 1, 'Link einfügen oder auf YouTube suchen', C.faint);

  drawInput(scr, fx, by + 3, fieldW, state.url, state.caret, true, t, Boolean(state.inputError));

  if (state.inputError) {
    centerText(scr, by + 6, state.inputError, C.red);
  } else if (state.clipboardUrl && !state.url) {
    centerText(scr, by + 6, `Zwischenablage: ${truncate(state.clipboardUrl, 46)} · ⌃V einsetzen`, C.mint);
  } else if (state.history.length && !state.url) {
    centerText(scr, by + 6, `↑ letzte Suche: ${truncate(state.history[0]!, 42)}`, C.faint);
  } else {
    centerText(scr, by + 6, 'Ohne Link wird der Text als YouTube-Suche verstanden', C.faint);
  }

  const waveW = Math.min(scr.cols - 14, 78);
  if (waveW > 12 && bottom - (by + 7) > 1) {
    drawWave(scr, Math.floor((scr.cols - waveW) / 2), bottom, waveW, t);
  }
}

function drawInput(
  scr: Screen,
  x: number,
  y: number,
  w: number,
  text: string,
  caret: number,
  focused: boolean,
  t: number,
  hasError: boolean,
): void {
  const pulse = 0.35 + (Math.sin(t * 2) + 1) * 0.2;
  const border = hasError ? C.red : focused ? (pulse > 0.5 ? C.violet : C.borderHi) : C.border;

  scr.fillRect(x + 1, y + 1, w - 2, 1, ' ', C.text, C.panel);
  scr.box(x, y, w, 3, border, C.bg);
  if (focused) boxShine(scr, x, y, w, t, hasError ? C.red : C.violet);
  scr.text(x + 2, y + 1, '▸', focused ? C.violet : C.faint, C.panel);

  const innerX = x + 4;
  const avail = Math.max(4, w - 6);
  const caretOn = focused && blink(t);

  if (!text) {
    if (caretOn) scr.text(innerX, y + 1, '▏', C.violet, C.panel);
    scr.text(innerX + 1, y + 1, 'https://…  oder  Suchbegriff', C.faint, C.panel);
    return;
  }

  const { shown, caretCol } = windowText(text, caret, avail);
  scr.text(innerX, y + 1, shown, C.text, C.panel);
  if (caretOn) {
    const cx = Math.min(innerX + caretCol, x + w - 2);
    scr.put(cx, y + 1, ' ', C.panel, C.violet);
  }
}

/** Heading with the step indicator, wrapped onto its own row when space is tight. */
function drawStepHeader(
  scr: Screen,
  x: number,
  w: number,
  y: number,
  label: string,
  step: number,
  t: number,
): number {
  scr.text(x, y, label, C.muted, C.bg);
  const sx = x + w - 33;
  if (sx > x + textWidth(label) + 2) {
    drawStepper(scr, sx, y, step, t);
    return y;
  }
  drawStepper(scr, x, y + 1, step, t);
  return y + 1;
}

function drawVideoCard(
  scr: Screen,
  x: number,
  y: number,
  w: number,
  info: VideoInfo,
  _t: number,
): number {
  const inner = Math.max(8, w - 6);
  const titleLines = wrapText(info.title, inner, scr.rows >= 24 ? 2 : 1);
  const height = titleLines.length + 3;

  scr.fillRect(x + 1, y + 1, w - 2, height - 2, ' ', C.text, C.panel);
  scr.box(x, y, w, height, C.border, C.bg);

  let row = y + 1;
  for (const line of titleLines) {
    scr.text(x + 3, row, line, C.text, C.panel, BOLD);
    row++;
  }

  const meta = info.playlist
    ? [`${info.playlist.count} Videos`, info.uploader]
    : [info.uploader, fmtDuration(info.duration), info.viewCount ? `${fmtViews(info.viewCount)} Aufrufe` : undefined];
  scr.text(x + 3, row, truncate(meta.filter(Boolean).join('  ·  '), inner), C.muted, C.panel);

  if (info.isLive) {
    const label = 'LIVE';
    scr.text(x + w - 3 - textWidth(label), row, label, C.red, C.panel, BOLD);
  }

  return y + height;
}

function drawOptions(
  scr: Screen,
  x: number,
  y: number,
  w: number,
  items: OptionItem[],
  selected: number,
  t: number,
): void {
  items.forEach((item, i) => {
    const row = y + i;
    const on = i === selected;
    const fg = item.disabled ? C.faint : on ? C.text : C.muted;
    const bg = on ? C.elev : C.bg;

    scr.fill(x, row, w, ' ', fg, bg);
    const beat = (Math.sin(t * 3.2 + i * 0.6) + 1) / 2;
    if (on) {
      const accent = item.disabled ? C.borderHi : mix(C.violet, C.blue, beat * 0.85);
      scr.put(x, row, '▌', accent, bg);
    }
    scr.text(
      x + 2,
      row,
      on ? '◉' : '○',
      on ? mix(C.blue, 0xffffff, beat * 0.4) : C.borderHi,
      bg,
      BOLD,
    );

    const noteW = item.note ? textWidth(item.note) : 0;
    const titleMax = Math.max(6, w - 8 - (noteW ? noteW + 3 : 0));
    scr.text(x + 4, row, truncate(item.title, titleMax), fg, bg, on ? BOLD : 0);

    if (item.note) {
      scr.text(x + w - 2 - noteW, row, item.note, on ? C.muted : C.faint, bg);
    }
  });
}

function visibleRange(count: number, selected: number, height: number): [number, number] {
  if (count <= height) return [0, count];
  let start = Math.max(0, selected - Math.floor(height / 2));
  start = Math.min(start, count - height);
  return [start, start + height];
}

interface KindCard {
  icon: string;
  title: string;
  note: string;
  disabled: boolean;
}

/** Three horizontal cards, the active one with a glowing edge. */
function drawKindCards(
  scr: Screen,
  x: number,
  y: number,
  cardW: number,
  cards: KindCard[],
  selected: number,
  t: number,
): number {
  const gap = 2;
  const h = 5;

  cards.forEach((card, i) => {
    const cx = x + i * (cardW + gap);
    const on = i === selected;
    const beat = (Math.sin(t * 3.2 + i * 0.6) + 1) / 2;
    const bg = on ? C.elev : C.panel;
    const border = card.disabled ? C.border : on ? mix(C.violet, C.blue, beat * 0.85) : C.border;
    const titleFg = card.disabled ? C.faint : on ? C.text : C.muted;
    const noteFg = card.disabled ? C.faint : on ? C.muted : C.faint;

    scr.fillRect(cx, y, cardW, h, ' ', C.text, bg);
    scr.box(cx, y, cardW, h, border, bg);

    if (on) {
      const accent = mix(C.violet, C.blue, beat * 0.85);
      for (let r = 1; r < h - 1; r++) scr.put(cx, y + r, '▌', accent, bg);
    }

    const iconFg = card.disabled ? C.faint : on ? mix(C.blue, 0xffffff, beat * 0.45) : C.borderHi;
    scr.text(cx + 2, y + 1, card.icon, iconFg, bg, BOLD);
    scr.text(cx + 4, y + 1, truncate(card.title, cardW - 6), titleFg, bg, on ? BOLD : 0);
    scr.text(cx + 4, y + 2, truncate(card.note, cardW - 6), noteFg, bg);
    if (on && cardW >= 18) scr.text(cx + cardW - 3, y + 3, '↵', C.faint, bg);
  });

  return y + h;
}

function drawKind(ctx: ViewCtx): void {
  const { scr, state, t } = ctx;
  const info = state.info;
  if (!info) return;

  const { x, w } = column(scr);
  const gap = scr.rows >= 24 ? 2 : 1;
  let y = 3;
  y = drawVideoCard(scr, x, y, w, info, t) + gap;
  y = drawStepHeader(scr, x, w, y, 'Schritt 1 · Was soll geladen werden?', 0, t) + gap;

  const ffmpeg = Boolean(state.deps.ffmpeg);
  const cards: KindCard[] = [
    {
      icon: '▶',
      title: kindLabel('video'),
      note: ffmpeg ? kindDescription('video') : 'ffmpeg fehlt',
      disabled: !ffmpeg,
    },
    { icon: '▢', title: kindLabel('videoOnly'), note: kindDescription('videoOnly'), disabled: false },
    {
      icon: '♪',
      title: kindLabel('audio'),
      note: ffmpeg ? kindDescription('audio') : 'ffmpeg fehlt',
      disabled: !ffmpeg,
    },
  ];

  const cardW = Math.floor((w - 4) / 3);
  if (cardW >= 22) {
    drawKindCards(scr, x, y, cardW, cards, state.kindIndex, t);
    return;
  }

  // Narrow terminal: compact rows keep the labels readable.
  const items: OptionItem[] = cards.map((card) => ({
    title: card.title,
    note: card.note,
    disabled: card.disabled,
  }));
  drawOptions(scr, x, y, w, items, state.kindIndex, t);
}

function drawQuality(ctx: ViewCtx): void {
  const { scr, state, t } = ctx;
  const info = state.info;
  if (!info) return;

  const { x, w } = column(scr);
  const gap = scr.rows >= 24 ? 2 : 1;
  let y = 3;
  y = drawVideoCard(scr, x, y, w, info, t) + gap;
  y = drawStepHeader(scr, x, w, y, 'Schritt 2 · Qualität wählen', 1, t) + gap;

  const total = state.qualities.length;
  if (!total) return;

  // Card grid: three across on wide terminals, two or one when narrow.
  const perRow = w >= 72 ? 3 : w >= 44 ? 2 : 1;
  const cardGap = 2;
  const cardW = Math.floor((w - (perRow - 1) * cardGap) / perRow);
  const cardH = 5;
  const bottom = scr.rows - 3;
  const rows = Math.ceil(total / perRow);
  const room = Math.max(cardH, bottom - y + 1);
  const visibleRows = Math.max(1, Math.min(rows, Math.floor((room + 1) / (cardH + 1))));
  const selectedRow = Math.floor(state.qualityIndex / perRow);
  const firstRow = Math.max(0, Math.min(selectedRow - Math.floor(visibleRows / 2), rows - visibleRows));

  if (rows > visibleRows) {
    const counter = `${firstRow + 1}–${Math.min(rows, firstRow + visibleRows)} von ${rows}`;
    scr.text(x + w - textWidth(counter), y - 1, counter, C.faint, C.bg);
  }

  const biggest = Math.max(...state.qualities.map((q) => q.bytes ?? 0), 1);

  for (let i = firstRow * perRow; i < Math.min(total, (firstRow + visibleRows) * perRow); i++) {
    const q = state.qualities[i]!;
    const slot = i - firstRow * perRow;
    const cx = x + (slot % perRow) * (cardW + cardGap);
    const cy = y + Math.floor(slot / perRow) * (cardH + 1);
    const on = i === state.qualityIndex;
    const beat = (Math.sin(t * 3.2 + i * 0.6) + 1) / 2;
    const bg = on ? C.elev : C.panel;
    const border = on ? mix(C.violet, C.blue, beat * 0.85) : C.border;

    scr.fillRect(cx, cy, cardW, cardH, ' ', C.text, bg);
    scr.box(cx, cy, cardW, cardH, border, bg);
    if (on) {
      const accent = mix(C.violet, C.blue, beat * 0.85);
      for (let r = 1; r < cardH - 1; r++) scr.put(cx, cy + r, '▌', accent, bg);
    }

    const star = i === 0 ? '★ ' : '';
    scr.text(cx + 2, cy + 1, truncate(star + q.label, cardW - 4), on ? C.text : C.muted, bg, on ? BOLD : 0);
    if (q.note) scr.text(cx + 2, cy + 2, truncate(q.note, cardW - 4), on ? C.muted : C.faint, bg);

    // Relative size bar, so 4K versus 720p is visible at a glance.
    const barW = Math.max(4, cardW - 4);
    if (q.bytes) {
      const filled = Math.max(1, Math.round((q.bytes / biggest) * barW));
      for (let b = 0; b < barW; b++) {
        const lit = b < filled;
        scr.put(
          cx + 2 + b,
          cy + 3,
          lit ? '█' : '░',
          lit ? mix(C.blue, C.violet, b / barW) : C.border,
          bg,
        );
      }
    }
  }
}

function drawConfirm(ctx: ViewCtx): void {
  const { scr, state, t } = ctx;
  const info = state.info;
  if (!info) return;

  const { x, w } = column(scr, 92);
  const gap = scr.rows >= 24 ? 2 : 1;
  let y = 3;
  y = drawVideoCard(scr, x, y, w, info, t) + gap;
  y = drawStepHeader(scr, x, w, y, 'Schritt 3 · Übersicht', 2, t) + gap;

  const q = state.qualities[state.qualityIndex];
  const ratio = state.clip && info.duration ? clipLength(state.clip) / info.duration : 1;
  const size = q?.bytes ? Math.round(q.bytes * ratio) : undefined;
  const tight = Boolean(size && state.freeBytes != null && size > state.freeBytes);

  const rows: Array<[string, string, string?]> = [
    ['Typ', kindLabel(state.kind), kindDescription(state.kind)],
    ['Qualität', q ? q.label : '—', q?.note],
    ['Größe', size ? `~ ${fmtBytes(size)}` : 'unbekannt'],
    ['Ausschnitt', state.clip ? clipLabel(state.clip) : 'ganzes Video', 'c'],
    ['Ordner', state.outDir, state.editingDir ? undefined : 'e'],
    ['Frei', state.freeBytes != null ? fmtBytes(state.freeBytes) : 'unbekannt'],
  ];
  if (info.playlist) {
    rows.push(['Playlist', state.playlist ? `alle ${info.playlist.count} Videos` : 'nur dieses Video', 'p']);
  }

  const editingClip = state.clipDraft.field !== null;
  const height = rows.length + 2 + (state.clipError ? 1 : 0);
  scr.fillRect(x + 1, y + 1, w - 2, height - 2, ' ', C.text, C.panel);
  scr.box(x, y, w, height, C.border, C.bg, 'Zusammenfassung', C.faint, C.panel);

  let row = y + 1;
  for (const [key, value, hint] of rows) {
    scr.text(x + 3, row, key, C.faint, C.panel);
    if (key === 'Ausschnitt' && editingClip) {
      drawClipFields(scr, x, row, w, state, t);
    } else if (key === 'Ordner' && state.editingDir) {
      const { shown, caretCol } = windowText(state.outDir, state.dirCaret, Math.max(6, w - 18));
      const startX = x + 14;
      scr.text(startX, row, shown, C.text, C.panel);
      if (blink(t)) {
        scr.put(Math.min(startX + caretCol, x + w - 3), row, ' ', C.panel, C.violet);
      }
    } else {
      const color = key === 'Frei' && tight ? C.amber : C.text;
      scr.text(x + 14, row, truncate(value, Math.max(6, w - 20)), color, C.panel);
    }
    if (hint && !(key === 'Ausschnitt' && editingClip)) {
      scr.text(x + w - 2 - textWidth(hint), row, hint, C.faint, C.panel);
    }
    row++;
  }

  if (state.clipError) {
    scr.text(x + 3, row, truncate(state.clipError, Math.max(8, w - 6)), C.red, C.panel);
  }

  const opts: Array<[string, string, string]> = [
    ['k', 'Cookies', state.settings.cookies ?? 'aus'],
    ['u', 'Untertitel', state.settings.subs === 'off' ? 'aus' : state.settings.subs],
    ['b', 'SponsorBlock', state.settings.sponsorblock ? 'an' : 'aus'],
  ];
  if (info.chapters) {
    opts.push([
      'h',
      'Kapitel',
      state.settings.splitChapters ? `trennen (${info.chapters})` : `einbetten (${info.chapters})`,
    ]);
  }
  if (info.playlist) {
    opts.push(['i', 'Einträge', state.playlistItems || `alle ${info.playlist.count}`]);
  }

  const oy = y + height + 1;
  if (oy + opts.length + 1 < scr.rows - 2) {
    scr.fillRect(x + 1, oy + 1, w - 2, opts.length, ' ', C.text, C.panel);
    scr.box(x, oy, w, opts.length + 2, C.border, C.bg);
    scr.text(x + 1, oy, '─ Optionen ', C.muted, C.bg);

    const labelW = Math.max(...opts.map(([, label]) => textWidth(label)));
    const valueX = x + 7 + labelW + 2;

    opts.forEach(([key, label, value], i) => {
      const optRow = oy + 1 + i;
      const afterChip = chip(scr, x + 3, optRow, key, C.text, C.elev);
      scr.text(afterChip + 1, optRow, label, C.muted, C.panel);
      const active = value !== 'aus' && value !== 'keine';
      const editing = key === 'i' && state.editingItems;
      scr.text(
        valueX,
        optRow,
        truncate(value, Math.max(6, x + w - 3 - valueX)),
        editing ? C.text : active ? C.mint : C.faint,
        C.panel,
      );
      if (editing && blink(t)) scr.text(x + w - 3, optRow, '↵', C.violet, C.panel);
    });
  }
}

/** Inline editor for "von 0:30 bis 1:00" on the confirm screen. */
function drawClipFields(
  scr: Screen,
  x: number,
  row: number,
  w: number,
  state: AppState,
  t: number,
): void {
  const draft = state.clipDraft;
  let cx = x + 14;
  cx = scr.text(cx, row, 'von ', C.faint, C.panel);

  const start = windowText(draft.start, draft.startCaret, 8);
  scr.text(cx, row, (start.shown || ' ').padEnd(8), draft.field === 'start' ? C.text : C.muted, C.panel);
  if (draft.field === 'start' && blink(t)) scr.put(cx + start.caretCol, row, ' ', C.panel, C.violet);
  cx += 9;

  cx = scr.text(cx, row, 'bis ', C.faint, C.panel);
  const end = windowText(draft.end, draft.endCaret, 8);
  scr.text(cx, row, (end.shown || ' ').padEnd(8), draft.field === 'end' ? C.text : C.muted, C.panel);
  if (draft.field === 'end' && blink(t)) scr.put(cx + end.caretCol, row, ' ', C.panel, C.violet);

  const hint = draft.field === 'start' ? '↵ weiter' : '↵ übernehmen';
  const hx = x + w - 2 - textWidth(hint);
  if (hx > cx + 10) scr.text(hx, row, hint, C.faint, C.panel);
}

function stageText(d: DownloadView): string {
  switch (d.stage) {
    case 'start':
    case 'meta':
      return 'Verbindung wird aufgebaut';
    case 'download':
      if (d.parts > 1) return d.part >= 2 ? 'Audio-Stream wird geladen' : 'Video-Stream wird geladen';
      return 'Wird heruntergeladen';
    case 'merge':
      return 'Streams werden zusammengeführt';
    case 'convert':
      return 'Audio wird konvertiert';
    case 'metadata':
      return 'Metadaten werden eingebettet';
    case 'skip':
      return 'Datei existiert bereits';
    case 'done':
      return 'Fertig';
  }
}

function drawStageRail(
  scr: Screen,
  x: number,
  y: number,
  w: number,
  d: DownloadView,
  t: number,
): number {
  const multi = d.parts > 1;
  const labels = multi ? ['Meta', 'Video', 'Audio', 'Merge', 'Fertig'] : ['Meta', 'Video', 'Merge', 'Fertig'];

  let active = 0;
  if (d.stage === 'download') active = multi ? (d.part >= 2 ? 2 : 1) : 1;
  else if (d.stage === 'merge' || d.stage === 'convert' || d.stage === 'metadata') active = multi ? 3 : 2;
  else if (d.stage === 'done' || d.stage === 'skip') active = labels.length - 1;

  const pulse = (Math.sin(t * 4.4) + 1) / 2;
  // Narrow terminals drop the chip padding and the arrows instead of truncating.
  const compact = w < 64;
  let cx = x;

  labels.forEach((label, i) => {
    const done = d.stage === 'done' || d.stage === 'skip' ? true : i < active;
    const on = !done && i === active;
    const glyph = done ? '✓' : on ? '●' : '○';
    const fg = done ? C.mint : on ? mix(C.blue, 0xffffff, pulse * 0.3) : C.faint;
    const text = compact ? `${glyph}${label}` : `${glyph} ${label}`;
    if (cx + textWidth(text) + (compact ? 1 : 3) > x + w) return;

    if (compact) {
      cx = scr.text(cx, y, text, fg, C.bg, on ? BOLD : 0) + 1;
    } else {
      cx = chip(scr, cx, y, text, fg, on ? C.elev : C.bg, on ? BOLD : 0) + 1;
    }
    if (i < labels.length - 1) {
      cx = scr.text(cx, y, compact ? ' ' : '›', C.border, C.bg) + 1;
    }
  });

  return y;
}

function drawDownload(ctx: ViewCtx): void {
  const { scr, state, t } = ctx;
  const d = state.download;
  const info = state.info;
  if (!d || !info) return;

  const { x, w } = column(scr, 96);
  let y = 3;

  const titleLines = wrapText(info.title, w, scr.rows >= 24 ? 2 : 1);
  for (const line of titleLines) {
    scr.text(x, y, line, C.text, C.bg, BOLD);
    y++;
  }

  const q = state.qualities[state.qualityIndex];
  const meta = [kindLabel(state.kind), q?.label].filter(Boolean).join('  ·  ');
  scr.text(x, y, truncate(meta, w), C.faint, C.bg);
  y += 2;

  if (d.item && d.item.count > 1) {
    chip(scr, x, y, `Video ${d.item.index} von ${d.item.count}`, C.violet, C.elev);
    y += 2;
  } else if (!state.playlist) {
    y = drawStageRail(scr, x, y, w, d, t) + 2;
  }

  const pct = `${Math.round(d.percent)} %`;
  scr.text(x, y, 'FORTSCHRITT', C.faint, C.bg);
  gradText(scr, x + w - textWidth(pct), y, pct, STOPS, t, C.bg, BOLD);
  y += 1;
  drawBar(scr, x, y, w, d.percent / 100, t, d.stage === 'done');
  y += 1;

  const post = d.stage === 'merge' || d.stage === 'convert' || d.stage === 'metadata' || d.stage === 'done';
  if (d.parts > 1 && d.filePercent > 0 && !post) {
    const partLabel = `Stream ${Math.min(Math.max(d.part, 1), d.parts)}/${d.parts}`;
    scr.text(x, y, partLabel, C.faint, C.bg);
    const spct = `${Math.round(d.filePercent)} %`;
    const sx = x + textWidth(partLabel) + 2;
    const sw = w - (sx - x) - textWidth(spct) - 2;
    if (sw > 6) drawStreamBar(scr, sx, y, sw, d.filePercent / 100, t);
    scr.text(x + w - textWidth(spct), y, spct, C.muted, C.bg);
    y += 1;
  }

  if (d.rateHistory.length > 1) {
    const peak = Math.max(...d.rateHistory, d.rateBps ?? 0, 1) * 1.15;
    drawSparkline(scr, x, y, w, d.rateHistory, peak);
    y += 2;
  } else {
    y += 1;
  }

  scr.text(x, y, spinner(state.frame), d.stage === 'done' ? C.mint : C.blue, C.bg);
  scr.text(x + 2, y, stageText(d), C.text, C.bg);

  const rate = d.rateBps ?? parseSize(d.speed);
  const etaSeconds = d.etaSeconds ?? (d.eta ? parseTime(d.eta) : undefined);
  const rightBits = [
    rate ? `${fmtBytes(rate)}/s` : d.speed,
    d.bytesDone != null && d.bytesTotal
      ? `${fmtBytes(d.bytesDone)} / ${fmtBytes(d.bytesTotal)}`
      : d.total
        ? `${d.downloaded ?? '?'} / ${d.total}`
        : undefined,
    d.etaSeconds != null
      ? `noch ${fmtTime(d.etaSeconds)}`
      : etaSeconds
        ? `noch ${fmtTime(etaSeconds)}`
        : d.eta
          ? `ETA ${d.eta}`
          : undefined,
  ].filter(Boolean) as string[];
  const right = rightBits.join('   ');
  const rx = x + w - textWidth(right);
  if (right) {
    if (rx > x + 26) {
      scr.text(rx, y, right, C.muted, C.bg);
    } else {
      y += 1;
      scr.text(x, y, truncate(right, w), C.muted, C.bg);
    }
  }
  y += 2;

  drawMeter(scr, x, y, Math.min(w, 44), t, d.stage === 'download');
  y += 2;

  scr.text(x, y, `läuft seit ${fmtClock(Date.now() - d.startedAt)}`, C.faint, C.bg);

  if (d.cancelAsk) {
    const boxW = Math.min(48, scr.cols - 8);
    const bx = Math.floor((scr.cols - boxW) / 2);
    const by = Math.max(3, Math.floor(scr.rows / 2) - 2);
    const beat = (Math.sin(t * 5.4) + 1) / 2;
    scr.fillRect(bx, by, boxW, 5, ' ', C.text, C.elev);
    scr.box(bx, by, boxW, 5, mix(C.amber, 0xffffff, 0.12 + beat * 0.3), C.elev);
    scr.text(bx + 3, by + 1, 'Download abbrechen?', C.text, C.elev, BOLD);
    scr.text(bx + 3, by + 3, '↵ ja     esc weiter', C.faint, C.elev);
  }
}

function drawDone(ctx: ViewCtx): void {
  const { scr, state, t } = ctx;
  const done = state.done;
  if (!done) return;

  const w = Math.max(30, Math.min(scr.cols - 8, 84));
  const top = 3;
  const bottom = scr.rows - 3;
  const thumb = done.thumb;
  const extraFiles = done.files.length > 3 ? 1 : 0;
  const blockH = 6 + Math.min(done.files.length, 3) + extraFiles + (thumb ? thumb.h + 1 : 0);
  let y = top + Math.max(0, Math.floor((bottom - top + 1 - blockH) / 2));

  const age = (Date.now() - done.at) / 1000;
  const thumbRect = thumb
    ? { x: Math.floor((scr.cols - thumb.w) / 2), y, w: thumb.w, h: thumb.h }
    : undefined;
  drawConfetti(
    scr,
    Math.floor(scr.cols / 2),
    y + Math.floor(blockH / 2),
    age,
    Math.min(72, scr.cols - 6),
    blockH + 4,
    thumbRect,
  );

  if (thumb) {
    drawThumb(scr, Math.floor((scr.cols - thumb.w) / 2), y, thumb);
    y += thumb.h + 1;
  }

  const headline = 'Fertig';
  const hx = Math.floor((scr.cols - (textWidth(headline) + 4)) / 2);
  scr.fill(Math.max(1, hx - 2), y, Math.min(scr.cols - 2, textWidth(headline) + 6), ' ', C.text, C.bg);
  scr.text(hx, y, '✓', C.mint, C.bg, BOLD);
  scr.text(hx + 2, y, headline, C.text, C.bg, BOLD);
  const since = Date.now() - done.at;
  if (since < 2600) {
    sparkles(scr, hx + 1, y, since / 1000, 7, 14, {
      x: hx - 1,
      y,
      w: textWidth(headline) + 4,
      h: 1,
    });
  }

  const sub = done.skipped
    ? 'war bereits vorhanden'
    : `in ${fmtClock(done.seconds * 1000)}`;
  scr.fill(0, y + 1, scr.cols, ' ', C.faint, C.bg);
  centerText(scr, y + 1, sub, C.faint);
  y += 3;

  if (!done.files.length) {
    centerText(scr, y, 'Datei wurde gespeichert', C.muted);
    y++;
  }

  for (const file of done.files.slice(0, 3)) {
    const text = truncate(basename(file), Math.min(w, 64));
    const tx = Math.floor((scr.cols - textWidth(text) - 2) / 2);
    scr.text(tx, y, '▸', C.mint, C.bg);
    scr.text(tx + 2, y, text, C.text, C.bg);
    y++;
  }

  if (done.files.length > 3) {
    centerText(scr, y, `+ ${done.files.length - 3} weitere Dateien`, C.faint);
    y++;
  }

  y++;
  centerText(scr, y, truncate(done.dir.replace(homedir(), '~'), w), C.faint);
  y += 2;

  const queue = state.queue;
  const rowsShown = Math.min(queue.length, Math.max(1, scr.rows - 4 - y - 2));
  if (queue.length && rowsShown > 0) {
    const boxW = Math.min(w, 64);
    const bx = Math.floor((scr.cols - boxW) / 2);
    const boxH = rowsShown + 2;
    scr.fillRect(bx, y, boxW, boxH, ' ', C.text, C.panel);
    scr.box(bx, y, boxW, boxH, C.border, C.panel);
    scr.text(bx + 1, y, `─ Warteschlange · ${queue.length} `, C.violet, C.panel, BOLD);
    for (let i = 0; i < rowsShown; i++) {
      const item = queue[i]!;
      scr.text(bx + 3, y + 1 + i, truncate(item.title, boxW - 6), C.muted, C.panel);
    }
    if (queue.length > rowsShown) {
      scr.text(bx + boxW - 2 - textWidth('…'), y + 1 + rowsShown - 1, '…', C.faint, C.panel);
    }
  }
}

function drawError(ctx: ViewCtx): void {
  const { scr, state } = ctx;
  const error = state.error;
  if (!error) return;

  const { x, w } = column(scr, 86);
  const detailLines = error.detail ? wrapText(error.detail, Math.max(10, w - 8), 4) : [];
  const hintLines = error.hint ? wrapText(error.hint, Math.max(10, w - 8), 3) : [];
  const height = detailLines.length + hintLines.length + 4 + (hintLines.length ? 1 : 0);
  const y = Math.max(4, Math.min(6, scr.rows - 4 - height));

  scr.fillRect(x + 1, y + 1, w - 2, height - 2, ' ', C.text, C.panel);
  scr.box(x, y, w, height, C.red, C.bg);
  scr.text(x + 3, y + 1, '✕  Fehler', C.red, C.panel, BOLD);
  scr.text(x + 3, y + 2, truncate(error.title, w - 8), C.text, C.panel, BOLD);
  detailLines.forEach((line, i) => {
    scr.text(x + 3, y + 3 + i, line, C.faint, C.panel);
  });
  hintLines.forEach((line, i) => {
    scr.text(x + 3, y + 4 + detailLines.length + i, line, C.amber, C.panel);
  });
}


/** The queue screen: reachable from anywhere with "w", starts with enter. */
function drawQueue(ctx: ViewCtx): void {
  const { scr, state, t } = ctx;
  const queue = state.queue;
  const { x, w } = column(scr, 84);
  let y = 3;

  const totalBytes = queue.reduce((sum, item) => sum + (item.bytes ?? 0), 0);
  const count = queue.length ? `${queue.length} Einträge` : 'leer';
  const right = totalBytes ? `${count}  ·  ~ ${fmtBytes(totalBytes)}` : count;
  const chipW = textWidth(right) + 2;
  scr.fill(x + w - chipW, y, chipW, ' ', C.text, C.elev);
  scr.text(x + w - chipW + 1, y, right, C.muted, C.elev, BOLD);
  scr.put(x, y, '▌', C.violet, C.bg);
  scr.text(x + 2, y, 'Warteschlange', C.text, C.bg, BOLD);
  y += 2;

  const frameH = Math.max(4, scr.rows - 3 - y + 1);
  scr.box(x, y, w, frameH, C.border, C.bg);
  scr.text(x + 1, y, '─ Einträge ', C.muted, C.bg, BOLD);
  const running = state.download ? '● 1 läuft' : 'bereit';
  scr.text(x + w - 1 - textWidth(` ${running} `), y, ` ${running} `, state.download ? C.blue : C.faint, C.bg);

  if (!queue.length) {
    centerText(scr, y + Math.floor(frameH / 2), 'Noch nichts eingereiht', C.faint);
    centerText(
      scr,
      y + Math.floor(frameH / 2) + 1,
      'In den Treffern mit ␣ einreihen',
      C.faint,
    );
    return;
  }

  const innerRows = frameH - 2;
  const perScreen = Math.max(1, Math.floor((innerRows + 1) / 3));
  const start = Math.max(
    0,
    Math.min(state.queueIndex - Math.floor(perScreen / 2), Math.max(0, queue.length - perScreen)),
  );
  const end = Math.min(queue.length, start + perScreen);

  if (queue.length > perScreen) {
    const counter = ` ${start + 1}–${end} von ${queue.length} `;
    scr.text(x + w - 1 - textWidth(counter), y, counter, C.faint, C.bg);
  }

  queue.slice(start, end).forEach((item, i) => {
    const index = start + i;
    const on = index === state.queueIndex;
    const row = y + 1 + i * 3;
    const bg = on ? C.elev : C.bg;
    const beat = (Math.sin(t * 3.2 + i * 0.6) + 1) / 2;

    scr.fill(x + 1, row, w - 2, ' ', on ? C.text : C.muted, bg);
    scr.fill(x + 1, row + 1, w - 2, ' ', on ? C.muted : C.faint, bg);
    if (on) {
      const accent = mix(C.violet, C.blue, beat * 0.85);
      scr.put(x + 1, row, '▌', accent, bg);
      scr.put(x + 1, row + 1, '▌', accent, bg);
    }

    scr.text(
      x + 3,
      row,
      String(index + 1).padStart(2, ' '),
      on ? mix(C.blue, 0xffffff, beat * 0.4) : C.borderHi,
      bg,
      BOLD,
    );
    scr.text(x + 7, row, truncate(item.title, Math.max(8, w - 12)), on ? C.text : C.muted, bg, on ? BOLD : 0);

    const quality = item.label ?? (item.height ? `${item.height}p` : 'beste Qualität');
    const meta = [kindLabel(item.kind), quality, item.bytes ? `~ ${fmtBytes(item.bytes)}` : undefined]
      .filter(Boolean)
      .join('  ·  ');
    scr.text(x + 7, row + 1, truncate(meta, Math.max(8, w - 12)), on ? C.muted : C.faint, bg);
  });
}

/** Waiting screen: shimmering label, flickering block matrix and the detail. */
function drawBusy(ctx: ViewCtx, label: string, detail: string, color: number): void {
  const { scr, state, t } = ctx;
  const top = 3;
  const bottom = scr.rows - 3;
  const matrixW = Math.max(16, Math.min(44, Math.floor(scr.cols * 0.46)));
  const matrixH = 5;
  const blockH = 2 + matrixH + 2;
  const y = top + Math.max(0, Math.floor((bottom - top + 1 - blockH) / 2));
  const total = textWidth(label) + 2;
  const x = Math.floor((scr.cols - total) / 2);

  scr.text(x, y, spinner(state.frame), color, C.bg);
  shimmerText(scr, x + 2, y, label, t, C.muted, C.text);

  drawMatrix(scr, Math.floor((scr.cols - matrixW) / 2), y + 2, matrixW, matrixH, t);
  centerText(scr, y + 2 + matrixH + 1, truncate(detail, Math.min(64, scr.cols - 10)), C.faint);
}

function drawLoading(ctx: ViewCtx): void {
  drawBusy(ctx, 'Metadaten werden geladen', ctx.state.url, C.blue);
}

function drawSearch(ctx: ViewCtx): void {
  drawBusy(ctx, 'YouTube wird durchsucht', `„${ctx.state.search?.query ?? ''}"`, C.sky);
}

/** Pixel-art preview of the highlighted search result. */
function drawThumbCard(ctx: ViewCtx, x: number, y: number, entry: SearchEntry | undefined, t: number): void {
  const { scr } = ctx;
  const w = SEARCH_THUMB_W + 2;
  const h = SEARCH_THUMB_H + 2;

  scr.fillRect(x, y, w, h, ' ', C.text, C.panel);
  scr.box(x, y, w, h, C.border, C.bg);
  scr.text(x + 1, y, '─ Vorschau ', C.muted, C.bg);

  const thumb = entry?.thumbUrl ? thumbOf(entry.thumbUrl, SEARCH_THUMB_W, SEARCH_THUMB_H) : null;
  if (thumb) {
    drawThumb(scr, x + 1, y + 1, thumb);
    return;
  }

  // Placeholder while the image is fetched: dark pixel grid with a soft sweep.
  const sweep = ((t * 0.55) % 1) * SEARCH_THUMB_W;
  for (let row = 0; row < SEARCH_THUMB_H; row++) {
    for (let col = 0; col < SEARCH_THUMB_W; col++) {
      const glow = Math.max(0, 1 - Math.abs(col - sweep) / 6);
      scr.put(
        x + 1 + col,
        y + 1 + row,
        '░',
        mix(C.border, mix(C.violet, C.blue, 0.5), 0.15 + glow * 0.4),
        C.panel,
      );
    }
  }
}

function drawResults(ctx: ViewCtx): void {
  const { scr, state, t } = ctx;
  const list = state.search;
  if (!list) return;

  const { x, w } = column(scr, 96);
  let y = 3;

  // Search line: accent edge, query, and a result-count chip.
  const count = `${list.entries.length} Treffer`;
  const chipW = textWidth(count) + 2;
  scr.fill(x + w - chipW, y, chipW, ' ', C.text, C.elev);
  scr.text(x + w - chipW + 1, y, count, C.muted, C.elev, BOLD);
  scr.put(x, y, '▌', C.violet, C.bg);
  scr.text(x + 2, y, truncate(list.query, Math.max(8, w - chipW - 5)), C.text, C.bg, BOLD);
  y += 2;

  const cardW = SEARCH_THUMB_W + 2;
  const cardH = SEARCH_THUMB_H + 2;
  const current = list.entries[list.index];
  const side = w >= cardW + 42;
  const stacked = !side && scr.rows >= 26 && scr.cols >= cardW + 4;

  let frameW = w;
  let frameY = y;
  if (side) {
    frameW = w - cardW - 3;
    drawThumbCard(ctx, x + w - cardW, y, current, t);
  } else if (stacked) {
    drawThumbCard(ctx, Math.floor((scr.cols - cardW) / 2), y, current, t);
    frameY = y + cardH + 1;
  }

  const total = list.entries.length;
  const frameH = Math.max(4, scr.rows - 3 - frameY + 1);
  const innerRows = frameH - 2;
  // Each entry is two lines plus one blank row between entries.
  const perScreen = Math.max(1, Math.floor((innerRows + 1) / 3));
  const start =
    total > perScreen
      ? Math.min(Math.max(0, list.index - Math.floor(perScreen / 2)), total - perScreen)
      : 0;
  const end = Math.min(total, start + perScreen);

  // Frame, with the heading and the scroll position set into the top border.
  scr.box(x, frameY, frameW, frameH, C.border, C.bg);
  scr.text(x + 1, frameY, '─ Treffer ', C.violet, C.bg, BOLD);
  const more = total >= state.searchCount;
  const suffix = more ? '+' : '';
  const counter =
    total > perScreen ? `${start + 1}–${end} von ${total}${suffix}` : `alle ${total}${suffix}`;
  const counterText = ` ${counter} `;
  scr.text(x + frameW - 1 - textWidth(counterText), frameY, counterText, C.faint, C.bg);

  const innerX = x + 1;
  const innerW = frameW - 2;

  // Scroll thumb on the right edge, so long result lists show their position.
  if (total > perScreen) {
    const thumbH = Math.max(1, Math.round((innerRows * perScreen) / total));
    const maxScroll = total - perScreen;
    const pos = maxScroll > 0 ? Math.round(((innerRows - thumbH) * start) / maxScroll) : 0;
    for (let r = 0; r < innerRows; r++) {
      const onThumb = r >= pos && r < pos + thumbH;
      scr.put(
        x + frameW - 1,
        frameY + 1 + r,
        onThumb ? '█' : '│',
        onThumb ? mix(C.violet, C.blue, 0.45) : C.border,
        C.bg,
      );
    }
  }

  list.entries.slice(start, end).forEach((item, i) => {
    const index = start + i;
    const on = index === list.index;
    const row = frameY + 1 + i * 3;
    const bg = on ? C.elev : C.bg;
    const beat = (Math.sin(t * 3.2 + i * 0.6) + 1) / 2;

    scr.fill(innerX, row, innerW, ' ', on ? C.text : C.muted, bg);
    scr.fill(innerX, row + 1, innerW, ' ', on ? C.muted : C.faint, bg);
    if (on) {
      const accent = mix(C.violet, C.blue, beat * 0.85);
      scr.put(innerX, row, '▌', accent, bg);
      scr.put(innerX, row + 1, '▌', accent, bg);
    }

    scr.text(
      innerX + 2,
      row,
      String(index + 1).padStart(2, ' '),
      on ? mix(C.blue, 0xffffff, beat * 0.4) : C.borderHi,
      bg,
      BOLD,
    );

    // Duration sits on the right of the title line so lengths are easy to scan.
    const dur = item.isPlaylist || !item.duration ? undefined : fmtDuration(item.duration);
    const durW = dur ? textWidth(dur) + 2 : 0;
    const textX = innerX + 5;
    const titleMax = Math.max(6, innerW - 7 - durW);
    scr.text(textX, row, truncate(item.title, titleMax), on ? C.text : C.muted, bg, on ? BOLD : 0);
    if (dur && innerW >= 26) {
      scr.text(innerX + innerW - 2 - textWidth(dur), row, dur, on ? C.muted : C.faint, bg);
    }

    const meta = [
      item.isPlaylist ? 'Playlist' : undefined,
      item.uploader,
      item.views ? `${fmtViews(item.views)} Aufrufe` : undefined,
    ]
      .filter(Boolean)
      .join('  ·  ');
    scr.text(textX, row + 1, truncate(meta, Math.max(8, innerW - 9)), on ? C.muted : C.faint, bg);
    if (item.id && state.archive.includes(item.id)) {
      scr.text(innerX + innerW - 3, row + 1, '✓', C.mint, bg, BOLD);
    }
  });
}
