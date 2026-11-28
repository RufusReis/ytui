import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { CookieSource, Settings, SubMode } from './state.ts';

export interface Config {
  lastDir?: string;
  recentDirs: string[];
  searchHistory: string[];
  archive: string[];
  settings: Settings;
}

const MAX_RECENT = 5;
const MAX_HISTORY = 8;
const MAX_ARCHIVE = 600;

export const COOKIE_SOURCES: CookieSource[] = ['safari', 'chrome', 'firefox', 'edge', 'brave'];
export const SUB_MODES: SubMode[] = ['off', 'de', 'en', 'de+en'];

export const DEFAULT_SETTINGS: Settings = {
  cookies: null,
  subs: 'off',
  sponsorblock: false,
  splitChapters: false,
  animations: true,
  theme: 'violett',
};

export function configPath(): string {
  const base = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), '.config');
  return join(base, 'ytui', 'config.json');
}

function strList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0).slice(0, max);
}

function readSettings(raw: any): Settings {
  const s = raw?.settings ?? {};
  return {
    cookies: COOKIE_SOURCES.includes(s.cookies) ? s.cookies : null,
    subs: SUB_MODES.includes(s.subs) ? s.subs : 'off',
    sponsorblock: Boolean(s.sponsorblock),
    splitChapters: Boolean(s.splitChapters),
    animations: s.animations === false ? false : true,
    theme: typeof s.theme === 'string' && s.theme ? s.theme : 'violett',
  };
}

export function loadConfig(): Config {
  try {
    const raw = JSON.parse(readFileSync(configPath(), 'utf8'));
    return {
      lastDir: typeof raw?.lastDir === 'string' && raw.lastDir ? raw.lastDir : undefined,
      recentDirs: strList(raw?.recentDirs, MAX_RECENT),
      searchHistory: strList(raw?.searchHistory, MAX_HISTORY),
      archive: strList(raw?.archive, MAX_ARCHIVE),
      settings: readSettings(raw),
    };
  } catch {
    return { recentDirs: [], searchHistory: [], archive: [], settings: { ...DEFAULT_SETTINGS } };
  }
}

export function saveConfig(config: Config): void {
  try {
    const path = configPath();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  } catch {
    // A read-only home directory must never break a running download.
  }
}

/** Remember a folder as the new default and push it to the recents list. */
export function rememberDir(dir: string): Config {
  const config = loadConfig();
  const next: Config = {
    ...config,
    lastDir: dir,
    recentDirs: [dir, ...config.recentDirs.filter((entry) => entry !== dir)].slice(0, MAX_RECENT),
  };
  saveConfig(next);
  return next;
}

/** Keep the last searches so the home field can walk back through them. */
export function rememberSearch(query: string): Config {
  const config = loadConfig();
  const clean = query.trim();
  if (!clean) return config;
  const next: Config = {
    ...config,
    searchHistory: [clean, ...config.searchHistory.filter((entry) => entry !== clean)].slice(0, MAX_HISTORY),
  };
  saveConfig(next);
  return next;
}

/** Remember downloaded video ids, so results can show what is already on disk. */
export function rememberDownload(id: string | undefined): Config {
  const config = loadConfig();
  if (!id) return config;
  const next: Config = {
    ...config,
    archive: [id, ...config.archive.filter((entry) => entry !== id)].slice(0, MAX_ARCHIVE),
  };
  saveConfig(next);
  return next;
}

export function saveSettings(patch: Partial<Settings>): Config {
  const config = loadConfig();
  const next: Config = { ...config, settings: { ...config.settings, ...patch } };
  saveConfig(next);
  return next;
}
