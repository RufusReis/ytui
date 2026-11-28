import type { Key } from './tui/terminal.ts';

export interface EditBuffer {
  text: string;
  caret: number;
}

/** Apply a keypress to a single line text buffer. Returns true when handled. */
export function applyEdit(buf: EditBuffer, key: Key, maxLen = 600): boolean {
  const caret = Math.max(0, Math.min(buf.caret, buf.text.length));

  switch (key.name) {
    case 'char': {
      const ch = key.ch ?? '';
      if (!ch) return false;
      if (buf.text.length >= maxLen) return false;
      buf.text = buf.text.slice(0, caret) + ch + buf.text.slice(caret);
      buf.caret = caret + ch.length;
      return true;
    }
    case 'paste': {
      const text = (key.text ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
      if (!text) return false;
      buf.text = buf.text.slice(0, caret) + text + buf.text.slice(caret);
      buf.caret = caret + text.length;
      return true;
    }
    case 'backspace': {
      if (caret === 0) return false;
      buf.text = buf.text.slice(0, caret - 1) + buf.text.slice(caret);
      buf.caret = caret - 1;
      return true;
    }
    case 'delete': {
      if (caret >= buf.text.length) return false;
      buf.text = buf.text.slice(0, caret) + buf.text.slice(caret + 1);
      buf.caret = caret;
      return true;
    }
    case 'left': {
      buf.caret = Math.max(0, caret - 1);
      return true;
    }
    case 'right': {
      buf.caret = Math.min(buf.text.length, caret + 1);
      return true;
    }
    case 'home':
    case 'ctrl-a': {
      buf.caret = 0;
      return true;
    }
    case 'end':
    case 'ctrl-e': {
      buf.caret = buf.text.length;
      return true;
    }
    case 'ctrl-u': {
      buf.text = '';
      buf.caret = 0;
      return true;
    }
    case 'ctrl-w': {
      const left = buf.text.slice(0, caret).replace(/\s+$/, '');
      const idx = Math.max(left.lastIndexOf(' '), left.lastIndexOf('/'));
      const cut = idx < 0 ? 0 : idx + 1;
      buf.text = buf.text.slice(0, cut) + buf.text.slice(caret);
      buf.caret = cut;
      return true;
    }
  }
  return false;
}
