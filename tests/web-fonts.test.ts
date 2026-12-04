import { describe, expect, it } from 'vitest';
import * as fontkit from 'fontkit';
import { fileURLToPath } from 'node:url';

const fonts = [
  ['Inter', 'inter'],
  ['JetBrains Mono', 'jetbrains-mono'],
] as const;

describe('dashboard fonts', () => {
  it.each(fonts)('%s contains Latin letters and French accents', (_family, name) => {
    const latinPath = fileURLToPath(new URL(`../src/web/public/fonts/${name}-latin-var.woff2`, import.meta.url));
    const extPath = fileURLToPath(new URL(`../src/web/public/fonts/${name}-latin-ext-var.woff2`, import.meta.url));
    const latin = fontkit.openSync(latinPath);
    const extended = fontkit.openSync(extPath);
    if (!('hasGlyphForCodePoint' in latin) || !('hasGlyphForCodePoint' in extended)) {
      throw new Error('Expected font files, not font collections');
    }
    // A partial Cyrillic subset previously contained A but not B, producing mixed-size text.
    for (const char of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzÀÂÇÉÈÊËÎÏÔÙÛÜàâçéèêëîïôùûüœŒ') {
      expect(latin.hasGlyphForCodePoint(char.codePointAt(0)!), `${name} missing ${char}`).toBe(true);
    }
    expect(extended.hasGlyphForCodePoint('Ÿ'.codePointAt(0)!)).toBe(true);
  });
});
