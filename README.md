# ytui

YouTube-Downloads im Terminal — eine schlanke TUI für [`yt-dlp`](https://github.com/yt-dlp/yt-dlp), geschrieben in TypeScript, ohne UI-Bibliothek und ohne Laufzeit-Abhängigkeiten.

Link oder Suchbegriff einwerfen, Qualität auf Karten wählen, herunterladen. Fortschritt, Etappen und Warteschlange laufen animiert im Terminal, Thumbnails erscheinen als Pixelbild, und Fehler werden auf Deutsch erklärt statt als roher yt-dlp-Log.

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

- **Suche und Links** — Suchbegriff oder YouTube-URL, Treffer mit Thumbnail, Kanal, Dauer und Größe; `m` lädt weitere Treffer nach, Suchhistorie und Zwischenablage-Link beim Start.
- **Qualitätskarten** — Video, Audio oder nur Video, mit Größenbalken, `★` für die beste Variante und Größenanzeige.
- **Warteschlange** — mit `␣` einreihen, mit `w` jederzeit ansehen, mit `↵` starten; danach läuft sie automatisch durch. Bereits geladene Videos erkennt ytui an einem Archiv (`✓` in den Treffern).
- **Etappen-Chips** — `✓ Meta › ✓ Video › ● Audio › ○ Merge › ○ Fertig`, dazu Geschwindigkeit, ETA und Fortschrittsbalken.
- **Ausschnitte** — Start- und Endzeit im Startfenster, geschnitten ohne Neukodierung.
- **Untertitel, Kapitel, SponsorBlock** — pro Download umschaltbar.
- **Fehler mit Hinweis** — Bot-Check, Alterssperre, gelöschte Videos, volle Platte, fehlendes ffmpeg: jeweils mit Vorschlag, was zu tun ist.
- **Themes** — `violett`, `mint`, `amber`, `mono`, außerdem `NO_COLOR`.
- **Datei-Aktionen** — nach dem Download abspielen, im Dateimanager zeigen, Pfad kopieren.

## Voraussetzungen

ytui selbst braucht nur **Bun** (empfohlen) **oder Node.js ≥ 22.18** — beides sind Einzeiler. Für die eigentlichen Downloads kommen zwei Programme von außen dazu:

| Programm | Wofür | Pflicht? |
| --- | --- | --- |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | lädt und liest die Videos | ja |
| [ffmpeg](https://ffmpeg.org) | Video+Audio zusammenführen, MP3, Thumbnails | sehr empfohlen — ohne ffmpeg nur fertige Einzeldateien |

## Installation in vier Schritten

### Schritt 1 — yt-dlp und ffmpeg installieren

**macOS** (mit [Homebrew](https://brew.sh)):

```bash
brew install yt-dlp ffmpeg
```

**Debian/Ubuntu:**

```bash
sudo apt update && sudo apt install -y ffmpeg pipx
pipx install yt-dlp
```

**Arch:**

```bash
sudo pacman -S yt-dlp ffmpeg
```

**Windows** (PowerShell):

```powershell
winget install yt-dlp
winget install ffmpeg
```

Kurz prüfen, ob beides erreichbar ist:

```bash
yt-dlp --version
ffmpeg -version | head -1
```

### Schritt 2 — Laufzeit installieren: Bun

Wenn du Bun schon hast (`bun --version`), überspringe diesen Schritt.

**macOS / Linux:**

```bash
curl -fsSL https://bun.sh/install | bash
```

**macOS mit Homebrew:**

```bash
brew install oven-sh/bun/bun
```

**Windows** (PowerShell):

```powershell
powershell -c "irm bun.sh/install.ps1 | iex"
```

**Über npm**, falls vorhanden:

```bash
npm install -g bun
```

Danach das Terminal neu öffnen und prüfen:

```bash
bun --version
```

> Kein Bun? ytui läuft auch mit Node.js — siehe [Ohne Bun](#ohne-bun-mit-nodejs).

### Schritt 3 — ytui installieren

**Variante A — global aus dem Repo** (Repo-URL anpassen):

```bash
bun add -g github:BENUTZERNAME/ytui
ytui
```

**Variante B — aus dem Quellcode** (gut zum Mitentwickeln):

```bash
git clone https://github.com/BENUTZERNAME/ytui.git
cd ytui
bun install
bun add -g .        # danach überall verfügbar: ytui
```

Ohne globale Installation startest du es direkt aus dem Ordner:

```bash
bun start           # entspricht: bun src/index.ts
bun src/index.ts "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
```

**Variante C — eine einzelne Programmdatei** (kein Bun beim Start nötig):

```bash
git clone https://github.com/BENUTZERNAME/ytui.git
cd ytui
bun install
bun run build       # erzeugt dist/ytui (nur für dein Betriebssystem)
./dist/ytui
```

Die Datei ist ca. 85 MB groß, weil die Laufzeit mit eingebaut ist. yt-dlp und ffmpeg werden trotzdem aus dem System verwendet.

### Schritt 4 — prüfen und starten

```bash
ytui --version
ytui --help
ytui
```

`ytui` ohne Argumente startet die Oberfläche. Beim ersten Start legt ytui seine Konfiguration unter `~/.config/ytui/config.json` an.

## Ohne Bun (mit Node.js)

ytui benutzt keine Bun-spezifischen APIs; ab **Node.js 22.18** läuft es direkt, ältere 22er-Versionen brauchen ein Flag:

```bash
git clone https://github.com/BENUTZERNAME/ytui.git
cd ytui
node src/index.ts            # Node ≥ 22.18
node --experimental-strip-types src/index.ts   # Node 22.6 – 22.17
```

Statt `ytui` schreibst du dann `node src/index.ts` (oder `bun start`, wenn Bun da ist). Ein Alias macht es kürzer:

```bash
# Pfad anpassen, dann an die ~/.zshrc (oder ~/.bashrc) anhängen:
alias ytui='node /pfad/zu/ytui/src/index.ts'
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
| `↵` | bestätigen / nächster Schritt |
| `esc` | zurück, Feld leeren |
| `␣` | in die Warteschlange (bzw. Datei abspielen) |
| `w` | Warteschlange öffnen — aus jeder Ansicht |
| `m` | 15 weitere Treffer laden |
| `u` | Untertitel: `off` → `de` → `en` → `de+en` |
| `b` | SponsorBlock-Segmente herausschneiden |
| `k` | Cookies aus dem Browser lesen (bei Bot-Check) |
| `h` | Kapitel als eigene Dateien trennen (wenn vorhanden) |
| `i` | Playlist-Auswahl, z. B. `1-3,7` |
| `f` / `y` | im Dateimanager zeigen / Pfad kopieren |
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

`--dir`, `--cookies`, `--subs`, `--sponsorblock` und `--theme` werden in der Konfiguration gemerkt; die Toggles im Startfenster ebenso.

### Konfiguration

```bash
~/.config/ytui/config.json          # XDG_CONFIG_HOME wird beachtet
```

Darin liegen Zielordner, zuletzt benutzte Ordner, Suchhistorie, das Archiv bereits geladener Videos und die Einstellungen. Die Datei kann jederzeit gelöscht werden — ytui legt sie neu an.

## Wenn etwas nicht klappt

| Meldung / Problem | Lösung |
| --- | --- |
| `command not found: ytui` | Bun-Bin-Ordner fehlt im `PATH`: `echo 'export PATH="$HOME/.bun/bin:$PATH"' >> ~/.zshrc` und Terminal neu öffnen |
| `command not found: bun` | Bun installieren (Schritt 2) oder den Node-Weg benutzen |
| `env: bun: No such file or directory` | Der Shebang findet Bun nicht — `PATH` prüfen oder mit `node src/index.ts` starten |
| `yt-dlp wurde nicht gefunden` | yt-dlp installieren (Schritt 1); bei pipx ggf. `pipx ensurepath` |
| Kein MP3 / kein Zusammenführen | ffmpeg fehlt (Schritt 1) |
| „Sign in to confirm you're not a bot" | `k` im Fehlerscreen oder `--cookies chrome`; der Browser sollte angemeldet sein |
| Nur Graustufen | `NO_COLOR` ist gesetzt oder `--theme mono` aktiv |
| Keine Animationen | `--no-anim` in diesem Lauf oder `settings.animations` in der Konfiguration |
| Darstellung zerhackt | Fenster zu schmal — ab ca. 80×24 sieht es wie gedacht aus |

Plattform-Details: Die Zwischenablage beim Start wird nur unter macOS gelesen (`pbpaste`), Einfügen mit `⌃V` geht überall. „Im Dateimanager zeigen" nutzt `open` (macOS), `xdg-open` (Linux) und `explorer` (Windows); „Pfad kopieren" braucht unter Linux `xclip`.

## Entwicklung

```bash
bun install
bun run typecheck     # tsc --noEmit
bun start             # Oberfläche aus dem Quellcode
bun run build         # einzelne Programmdatei nach dist/ytui
node src/index.ts     # derselbe Code ohne Bun
```

Aufbau: `src/index.ts` (Start, Flags), `src/app.ts` (Ablauf, Tastatur, Warteschlange), `src/views.ts` (alle Ansichten), `src/ui/` (Screen, Farben, Widgets, Thumbnails, Theme), `src/ytdlp.ts` (Aufrufe und Parser), `src/errors.ts` (Fehlerübersetzung), `src/config.ts` (Persistenz).

## Lizenz

MIT — siehe [LICENSE](LICENSE).
