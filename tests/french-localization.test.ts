import { describe, expect, it } from 'vitest';
import { translateString } from '../src/web/src/i18n/translate.js';
import { SETTINGS_SECTIONS } from '../src/web/src/utils/settings-sections.js';

describe('French dashboard localization', () => {
  it('translates labels and preserves whitespace and dynamic counters', () => {
    expect(translateString('  Einstellungen\n')).toBe('  Réglages\n');
    expect(translateString('PC-Sparprofil (360p)')).toBe('Profil PC modeste (360p)');
    expect(translateString('12 Zuschauer')).toBe('12 spectateurs');
  });

  it('leaves unknown strings and object prototype names unchanged', () => {
    expect(translateString('un texte inconnu')).toBe('un texte inconnu');
    expect(translateString('toString')).toBe('toString');
  });

  it('offers searchable settings labels in French', () => {
    expect(SETTINGS_SECTIONS.find((s) => s.id === 'delay')?.label).toBe('Délai');
  });
});
