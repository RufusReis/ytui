/**
 * Writes frames using absolute cursor positioning: only rows that actually
 * changed are repainted, and synchronized output keeps it flicker free.
 */
export class FrameWriter {
  private prev: string[] | null = null;
  private output: NodeJS.WriteStream;

  constructor(output: NodeJS.WriteStream = process.stdout) {
    this.output = output;
  }

  reset(): void {
    this.prev = null;
  }

  draw(lines: string[]): void {
    if (!this.prev || this.prev.length !== lines.length) {
      this.paint(lines);
      return;
    }
    let changed = false;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i] !== this.prev[i]) {
        changed = true;
        break;
      }
    }
    if (changed) this.paint(lines);
  }

  private paint(lines: string[]): void {
    let buf = '\x1b[?2026h';
    for (let i = 0; i < lines.length; i++) {
      if (this.prev && this.prev[i] === lines[i]) continue;
      buf += `\x1b[${i + 1};1H` + lines[i];
    }
    buf += '\x1b[?2026l';
    this.output.write(buf);
    this.prev = lines;
  }
}
