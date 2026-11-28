# ytui

YouTube-Downloads im Terminal — eine schlanke TUI für [`yt-dlp`](https://github.com/yt-dlp/yt-dlp), gebaut mit Bun und TypeScript, ohne UI-Bibliothek.

Suche oder Link einwerfen, Qualität auf Karten wählen, herunterladen. Fortschritt, Etappen und Warteschlange laufen animiert im Terminal, Thumbnails erscheinen als Pixelbild, Fehler werden auf Deutsch erklärt statt als roher yt-dlp-Log.

```
    ◆ ytui ·  youtube → lokal
  ────────────────────────────────────────────────
    Was möchtest du herunterladen?
    Link einfügen oder auf YouTube suchen

    ╭──────────────────────────────────────────╮
    │ ▸ ▏https://…  oder  Suchbegriff          │
    ╰──────────────────────────────────────────╯

  ────────────────────────────────────────────────
    ↵  laden   esc  leeren   ^C  beenden
```

## Funktionen

- **Suche und Links** — Suchbegriff oder YouTube-URL, Treffer mit Thumbnail, Kanal, Dauer und Größe; `m` lädt weitere Treffer nach. Suchhistorie und Zwischenablage-Link beim Start.
- **Qualitätskarten** — Video, Audio oder nur Video, mit Größenbalken, `★` für die beste Variante und Größenanzeige.
- **Warteschlange** — mit `␣` einreihen, mit `w` jederzeit ansehen, mit `↵` starten; danach läuft sie automatisch durch. Doppelte Downloads werden über ein Archiv erkannt (`✓` in den Treffern).
- **Etappen-Chips** — `✓ Meta › ✓ Video › ● Audio › ○ Merge › ○ Fertig`, dazu Geschwindigkeit, ETA und Fortschrittsbalken.
- **Ausschnitte** — Start- und Endzeit im Startfenster, geschnitten ohne Neukodierung.
- **Untertitel, Kapitel, SponsorBlock** — als Optionen pro Download umschaltbar.
- **Fehler mit Hinweis** — Bot-Check, Alterssperre, gelöschte Videos, volle Platte, fehlendes ffmpeg: jeweils mit Vorschlag, was zu tun ist.
- **Themes** — `violett`, `mint`, `amber`, `mono`, außerdem `NO_COLOR`.
- **Datei-Aktionen** — nach dem Download abspielen, im Finder zeigen, Pfad kopieren.

## Voraussetzungen

| Was | Wofür | Installation |
| --- | --- | --- |
| [Bun](https://bun.sh) ≥ 1.1 | führt ytui aus | `curl -fsSL https://bun.sh/install \| bash` |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | lädt die Videos | `brew install yt-dlp` · `pipx install yt-dlp` · `winget install yt-dlp` |
| [ffmpeg](https://ffmpeg.org) | Zusammenführen, MP3, Thumbnails | `brew install ffmpeg` · `sudo apt install ffmpeg` · `winget install ffmpeg` |

yt-dlp ist Pflicht, ffmpeg sehr empfohlen (ohne ffmpeg nur fertige Einzeldateien, kein MP3).

## Installation

**Global aus dem Repo** (Repo-URL anpassen):

```bash
bun add -g github:BENUTZERNAME/ytui
ytui
```

**Aus dem Quellcode:**

```bash
git clone https://github.com/BENUTZERNAME/ytui.git
cd ytui
bun install
bun start            # oder: bun src/index.ts
```

Wer `ytui` direkt im Terminal haben will, installiert den geklonten Ordner global:

```bash
bun add -g .         # danach überall: ytui
```

**Ohne Installation** aus dem geklonten Ordner:

```bash
bun src/index.ts "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
```

## Benutzung

```bash
ytui                              # Oberfläche starten
ytui <url>                        # direkt mit einem Link starten
ytui -a <url>                     # Audio-Download vorauswählen
ytui -d ~/Videos <url>            # Zielordner setzen
ytui -b links.txt                 # eine URL pro Zeile, läuft als Warteschlange
```

### Tasten

| Taste | Wirkung |
| --- | --- |
| `↑ ↓ ← →` | auswählen |
| `↵` | bestätigen / nächsten Schritt |
| `esc` | zurück, Feld leeren |
| `␣` | in die Warteschlange (bzw. Datei abspielen) |
| `w` | Warteschlange öffnen — aus jeder Ansicht |
| `m` | 15 weitere Treffer laden |
| `u` | Untertitel: `off` → `de` → `en` → `de+en` |
| `b` | SponsorBlock-Segmente herausschneiden |
| `k` | Cookies aus dem Browser lesen (bei Bot-Check) |
| `h` | Kapitel als eigene Dateien trennen (wenn vorhanden) |
| `i` | Playlist-Auswahl, z. B. `1-3,7` |
| `f` / `y` | im Finder zeigen / Pfad kopieren |
| `r` | nach einem Fehler erneut versuchen |
| `q` | beenden |

### Warteschlange

In den Treffern, bei Typ, Qualität und im Startfenster reiht `␣` ein. Mit `w` öffnest du die Warteschlange von überall — auch während ein Download läuft — und siehst Titel, Typ, Qualität und geschätzte Größe. `↵` startet die Verarbeitung ab dem markierten Eintrag, der Rest folgt automatisch; `x` entfernt einen Eintrag. Läuft schon ein Download, übernimmt die Warteschlange direkt danach.

### Optionen

| Option | Bedeutung |
| --- | --- |
| `-d, --dir <pfad>` | Zielordner (wird gemerkt) |
| `-a, --audio` | Audio-Download vorauswählen |
| `-b, --batch <datei>` | URL-Liste, `#` ist Kommentar |
| `--cookies <browser>` | Cookies aus `safari`, `chrome`, `firefox`, `edge`, `brave`; `--cookies none` schaltet ab |
| `--subs <sprache>` | `off`, `de`, `en`, `de+en` |
| `--sponsorblock` | Sponsoren-Segmente herausschneiden (`--no-sponsorblock` schaltet ab) |
| `--theme <name>` | `violett`, `mint`, `amber`, `mono` |
| `--no-anim` | Intro und Animationen aus — gilt nur für diesen Lauf |
| `-h, --help` · `-v, --version` | Hilfe · Version |

`--dir`, `--cookies`, `--subs`, `--sponsorblock` und `--theme` werden in der Konfiguration gemerkt; Toggles im Startfenster ebenso.

### Konfiguration

```bash
~/.config/ytui/config.json          # XDG_CONFIG_HOME wird beachtet
```

Darin liegen Zielordner, letzte Ordner, Suchhistorie, das Archiv bereits geladener Videos und die Einstellungen. Die Datei kann jederzeit gelöscht werden — ytui legt sie neu an.

## Hinweise

- **Bot-Check / „Sign in to confirm you're not a bot"**: ytui liest auf Wunsch die Cookies deines Browsers (`k` oder `--cookies chrome`). Der Browser sollte dafür angemeldet und geschlossen sein.
- **Zwischenablage beim Start** wird nur unter macOS gelesen (`pbpaste`). Das Einfügen mit `⌃V` funktioniert überall.
- **Datei-Aktionen** nutzen `open` (macOS), `xdg-open` (Linux) bzw. `explorer` (Windows); „Pfad kopieren" braucht unter Linux `xclip`.
- **Terminal**: echte TTY mit mindestens ca. 80×24, Farbe ab 256 Farben, Truecolor für die volle Palette. Sehr schmale Fenster (unter 64 Spalten) schalten auf eine kompakte Darstellung um.
- **`NO_COLOR`** erzwingt eine Graustufen-Palette, `--no-anim` friert Animationen ein (z. B. für Screenshots oder Aufzeichnungen).

## Entwicklung

```bash
bun install
bun run typecheck     # tsc --noEmit
bun start             # Oberfläche aus dem Quellcode
```

Aufbau: `src/index.ts` (Start, Flags), `src/app.ts` (Ablauf, Tastatur, Warteschlange), `src/views.ts` (alle Ansichten), `src/ui/` (Screen, Farben, Widgets, Thumbnails, Theme), `src/ytdlp.ts` (Aufrufe und Parser), `src/errors.ts` (Fehlerübersetzung), `src/config.ts` (Persistenz).

## Lizenz

MIT — siehe [LICENSE](LICENSE).
