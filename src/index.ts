#!/usr/bin/env bun
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { App, normalizeUrl } from './app.ts';
import {
  COOKIE_SOURCES,
  SUB_MODES,
  configPath,
  loadConfig,
  saveSettings,
} from './config.ts';
import type { CookieSource, Settings, SubMode } from './state.ts';
import { applyTheme, isTheme, themeNames } from './ui/theme.ts';

const VERSION = '1.1.0';

function help(): string {
  return [
    '',
    `  ytui ${VERSION} — YouTube-Downloads im Terminal (yt-dlp)`,
    '',
    '  Aufruf',
    '    ytui                     Oberfläche starten',
    '    ytui <url>               direkt mit einem Link starten',
    '    ytui -a                  direkt im Audio-Modus starten',
    '    ytui -b links.txt        Liste von Links abarbeiten',
    '',
    '  Optionen',
    '    -d, --dir <pfad>         Zielordner (wird gemerkt)',
    '    -a, --audio              Audio-Download vorauswählen',
    '    -b, --batch <datei>      eine URL pro Zeile, läuft als Warteschlange',
    '    --cookies <browser>      Cookies aus Safari/Chrome/Firefox/Edge/Brave',
    '    --cookies none           Cookies wieder abschalten',
    '    --subs <sprache>         Untertitel: off, de, en, de+en',
    '    --sponsorblock           Sponsoren-Segmente herausschneiden',
    '    --theme <name>           ' + themeNames().join(', '),
    '    --no-anim                Animationen und Intro aus',
    '    -h, --help               diese Hilfe',
    '    -v, --version            Version anzeigen',
    '',
    '  Tasten',
    '    ↑ ↓ ← →  Auswahl            ↵  bestätigen        esc  zurück',
    '    ␣        in Warteschlange   w  Warteschlange     m  mehr Treffer',
    '    u        Untertitel         b  SponsorBlock      k  Cookies',
    '    q        beenden',
    '',
    '  Konfiguration: ' + configPath(),
    '',
  ].join('\n');
}

function fail(message: string): never {
  console.error(`\n  ytui: ${message}\n`);
  process.exit(2);
}

function toolVersion(cmd: string, args: string[]): string | undefined {
  const result = spawnSync(cmd, args, { encoding: 'utf8', timeout: 10000 });
  if (result.error || result.status !== 0) return undefined;
  const first = (result.stdout ?? '').split('\n')[0]?.trim();
  return first || undefined;
}

const argv = process.argv.slice(2);
const downloads = join(homedir(), 'Downloads');
const config = loadConfig();
let dir =
  config.lastDir && existsSync(config.lastDir)
    ? config.lastDir
    : existsSync(downloads)
      ? downloads
      : process.cwd();
let url: string | undefined;
let audioOnly = false;
let theme: string | undefined;
let animations: boolean | undefined;
let cookies: CookieSource | null | undefined;
let subs: SubMode | undefined;
let sponsorblock: boolean | undefined;
let batchFile: string | undefined;


for (let i = 0; i < argv.length; i++) {
  const arg = argv[i]!;
  const valueOf = (flag: string): string => {
    const next = argv[++i];
    if (!next) fail(`${flag} erwartet einen Wert`);
    return next;
  };
  if (arg === '-h' || arg === '--help') {
    console.log(help());
    process.exit(0);
  }
  if (arg === '-v' || arg === '--version') {
    console.log(`ytui ${VERSION}`);
    process.exit(0);
  }
  if (arg === '-d' || arg === '--dir') {
    const value = argv[++i];
    if (!value) fail('--dir erwartet einen Pfad');
    dir = resolve(value);
    continue;
  }
  if (arg.startsWith('--dir=')) {
    dir = resolve(arg.slice('--dir='.length));
    continue;
  }
  if (arg === '-a' || arg === '--audio') {
    audioOnly = true;
    continue;
  }
  if (arg === '-b' || arg === '--batch') {
    batchFile = valueOf('--batch');
    continue;
  }
  if (arg.startsWith('--batch=')) {
    batchFile = arg.slice('--batch='.length);
    continue;
  }
  if (arg === '--theme') {
    theme = valueOf('--theme');
    continue;
  }
  if (arg.startsWith('--theme=')) {
    theme = arg.slice('--theme='.length);
    continue;
  }
  if (arg === '--no-anim') {
    animations = false;
    continue;
  }
  if (arg === '--anim') {
    animations = true;
    continue;
  }
  if (arg === '--sponsorblock') {
    sponsorblock = true;
    continue;
  }
  if (arg === '--no-sponsorblock') {
    sponsorblock = false;
    continue;
  }
  if (arg === '--subs') {
    const value = valueOf('--subs');
    if (!SUB_MODES.includes(value as SubMode)) fail(`--subs kennt nur: ${SUB_MODES.join(', ')}`);
    subs = value as SubMode;
    continue;
  }
  if (arg.startsWith('--subs=')) {
    const value = arg.slice('--subs='.length);
    if (!SUB_MODES.includes(value as SubMode)) fail(`--subs kennt nur: ${SUB_MODES.join(', ')}`);
    subs = value as SubMode;
    continue;
  }
  if (arg === '--cookies') {
    const value = valueOf('--cookies');
    if (value === 'none' || value === 'off') {
      cookies = null;
    } else if (COOKIE_SOURCES.includes(value as CookieSource)) {
      cookies = value as CookieSource;
    } else {
      fail(`--cookies kennt nur: ${COOKIE_SOURCES.join(', ')}, none`);
    }
    continue;
  }
  if (arg.startsWith('--cookies=')) {
    const value = arg.slice('--cookies='.length);
    if (value === 'none' || value === 'off') cookies = null;
    else if (COOKIE_SOURCES.includes(value as CookieSource)) cookies = value as CookieSource;
    else fail(`--cookies kennt nur: ${COOKIE_SOURCES.join(', ')}, none`);
    continue;
  }
  if (arg.startsWith('-')) fail(`unbekannte Option: ${arg}`);
  if (!url) url = arg;
}

const overrides: Partial<Settings> = {};
if (theme) {
  if (!isTheme(theme)) fail(`unbekanntes Theme: ${theme} (${themeNames().join(', ')})`);
  overrides.theme = theme;
}
if (cookies !== undefined) overrides.cookies = cookies;
if (subs) overrides.subs = subs;
if (sponsorblock != null) overrides.sponsorblock = sponsorblock;

// --no-anim / --anim gelten nur für diesen Lauf: ein einzelner Testlauf soll
// die Animationen nicht dauerhaft abschalten.
const runSettings: Partial<Settings> = animations == null ? {} : { animations };

if (Object.keys(overrides).length) saveSettings(overrides);
applyTheme(overrides.theme ?? config.settings.theme, {
  noColor: Boolean(process.env.NO_COLOR && process.env.NO_COLOR.trim()),
});

let batch: string[] | undefined;
if (batchFile) {
  let raw = '';
  try {
    raw = readFileSync(resolve(batchFile), 'utf8');
  } catch {
    fail(`Batch-Datei nicht lesbar: ${batchFile}`);
  }
  batch = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => normalizeUrl(line) ?? undefined)
    .filter((line): line is string => Boolean(line));
  if (!batch.length) fail('keine Links in der Batch-Datei gefunden');
  url = undefined;
}

const ytdlp = toolVersion('yt-dlp', ['--version']);
if (!ytdlp) {
  fail('yt-dlp wurde nicht gefunden. Installieren mit: brew install yt-dlp (oder pipx install yt-dlp)');
}

const ffmpegRaw = toolVersion('ffmpeg', ['-version']);
const ffmpeg = ffmpegRaw ? (/(\d+\.\d+(?:\.\d+)?)/.exec(ffmpegRaw.replace(/^ffmpeg version\s*/i, ''))?.[1] ?? 'ok') : undefined;

if (!process.stdout.isTTY) {
  fail('für die Oberfläche wird ein interaktives Terminal benötigt');
}

const app = new App({
  url,
  dir,
  deps: { ytdlp, ffmpeg },
  initialKind: audioOnly ? 'audio' : undefined,
  settings: { ...overrides, ...runSettings },
  batch,
});
app.start();
