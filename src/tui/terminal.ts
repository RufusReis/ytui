import { StringDecoder } from 'node:string_decoder';

export type KeyName =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'enter'
  | 'esc'
  | 'tab'
  | 'backspace'
  | 'delete'
  | 'home'
  | 'end'
  | 'pageup'
  | 'pagedown'
  | 'char'
  | 'paste'
  | 'ctrl-c'
  | 'ctrl-d'
  | 'ctrl-a'
  | 'ctrl-e'
  | 'ctrl-k'
  | 'ctrl-l'
  | 'ctrl-u'
  | 'ctrl-v'
  | 'ctrl-w'
  | 'unknown';

export interface Key {
  name: KeyName;
  ch?: string;
  text?: string;
}

export function isChar(key: Key, ch: string): boolean {
  return key.name === 'char' && (key.ch ?? '').toLowerCase() === ch;
}

const CSI_LETTER: Record<string, KeyName> = {
  A: 'up',
  B: 'down',
  C: 'right',
  D: 'left',
  H: 'home',
  F: 'end',
  Z: 'tab',
};

const CSI_TILDE: Record<string, KeyName> = {
  '1': 'home',
  '3': 'delete',
  '4': 'end',
  '5': 'pageup',
  '6': 'pagedown',
  '7': 'home',
  '8': 'end',
};

/** Raw-mode terminal with alt-screen handling and a small key decoder. */
export class Terminal {
  private decoder = new StringDecoder('utf8');
  private buf = '';
  private pasting = false;
  private pasteBuf = '';
  private escTimer: ReturnType<typeof setTimeout> | null = null;
  private keyHandlers: Array<(key: Key) => void> = [];
  private resizeHandlers: Array<() => void> = [];
  private entered = false;

  private input: NodeJS.ReadStream;
  private output: NodeJS.WriteStream;

  constructor(
    input: NodeJS.ReadStream = process.stdin,
    output: NodeJS.WriteStream = process.stdout,
  ) {
    this.input = input;
    this.output = output;
  }

  get cols(): number {
    return Math.max(20, this.output.columns ?? 80);
  }

  get rows(): number {
    return Math.max(8, this.output.rows ?? 24);
  }

  enter(): void {
    if (this.entered) return;
    this.entered = true;
    this.output.write('\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[?2004h\x1b[2J\x1b[H');
    if (this.input.isTTY) this.input.setRawMode(true);
    this.input.resume();
    this.input.on('data', this.handleData);
    this.output.on('resize', this.handleResize);
  }

  exit(): void {
    if (!this.entered) return;
    this.entered = false;
    this.clearEscTimer();
    this.input.off('data', this.handleData);
    this.output.off('resize', this.handleResize);
    if (this.input.isTTY) {
      try {
        this.input.setRawMode(false);
      } catch {
        // Terminal already gone; nothing to restore.
      }
    }
    this.input.pause();
    this.output.write('\x1b[0m\x1b[?2004l\x1b[?7h\x1b[?25h\x1b[?1049l');
  }

  onKey(handler: (key: Key) => void): void {
    this.keyHandlers.push(handler);
  }

  onResize(handler: () => void): void {
    this.resizeHandlers.push(handler);
  }

  private handleResize = (): void => {
    for (const handler of this.resizeHandlers) handler();
  };

  private handleData = (chunk: Buffer | string): void => {
    const s = typeof chunk === 'string' ? chunk : this.decoder.write(chunk as Buffer);
    this.clearEscTimer();
    this.buf += s;
    this.parse();
  };

  private emit(key: Key): void {
    for (const handler of this.keyHandlers) handler(key);
  }

  private scheduleEsc(): void {
    this.escTimer = setTimeout(() => {
      this.escTimer = null;
      this.buf = '';
      this.emit({ name: 'esc' });
    }, 30);
  }

  private clearEscTimer(): void {
    if (this.escTimer) {
      clearTimeout(this.escTimer);
      this.escTimer = null;
    }
  }

  private parse(): void {
    for (;;) {
      if (!this.buf) return;

      if (this.pasting) {
        const end = this.buf.indexOf('\x1b[201~');
        if (end === -1) {
          this.pasteBuf += this.buf;
          this.buf = '';
          return;
        }
        this.pasteBuf += this.buf.slice(0, end);
        this.buf = this.buf.slice(end + 6);
        this.pasting = false;
        const text = this.pasteBuf;
        this.pasteBuf = '';
        if (text) this.emit({ name: 'paste', text });
        continue;
      }

      if (this.buf.startsWith('\x1b[200~')) {
        this.pasting = true;
        this.buf = this.buf.slice(6);
        continue;
      }

      const cp = this.buf.codePointAt(0)!;

      if (cp === 0x1b) {
        if (this.buf.length === 1) {
          this.scheduleEsc();
          return;
        }
        const next = this.buf[1]!;
        if (next === '[' || next === 'O') {
          const m = /^\x1b[\[O]([0-9;]*?)([A-Za-z~])/.exec(this.buf);
          if (!m) {
            if (this.buf.length < 12) return;
            this.buf = this.buf.slice(1);
            this.emit({ name: 'esc' });
            continue;
          }
          this.buf = this.buf.slice(m[0].length);
          this.handleCsi(m[1] ?? '', m[2]!);
          continue;
        }
        this.buf = this.buf.slice(1);
        this.emit({ name: 'esc' });
        continue;
      }

      const ch = String.fromCodePoint(cp);
      this.buf = this.buf.slice(ch.length);
      this.handleChar(cp, ch);
    }
  }

  private handleCsi(params: string, final: string): void {
    if (final === '~') {
      const code = params.split(';')[0] ?? '';
      this.emit({ name: CSI_TILDE[code] ?? 'unknown' });
      return;
    }
    const name = CSI_LETTER[final];
    if (name) this.emit({ name });
  }

  private handleChar(cp: number, ch: string): void {
    switch (cp) {
      case 3:
        return this.emit({ name: 'ctrl-c' });
      case 4:
        return this.emit({ name: 'ctrl-d' });
      case 1:
        return this.emit({ name: 'ctrl-a' });
      case 5:
        return this.emit({ name: 'ctrl-e' });
      case 9:
        return this.emit({ name: 'tab' });
      case 10:
      case 13:
        return this.emit({ name: 'enter' });
      case 8:
      case 127:
        return this.emit({ name: 'backspace' });
      case 11:
        return this.emit({ name: 'ctrl-k' });
      case 12:
        return this.emit({ name: 'ctrl-l' });
      case 21:
        return this.emit({ name: 'ctrl-u' });
      case 22:
        return this.emit({ name: 'ctrl-v' });
      case 23:
        return this.emit({ name: 'ctrl-w' });
    }
    if (cp < 32) return this.emit({ name: 'unknown' });
    this.emit({ name: 'char', ch });
  }
}
