import { FR, FR_PATTERNS } from './fr.js';

export function translateString(value: string): string {
  const leading = /^\s*/.exec(value)?.[0] ?? '';
  const trailing = /\s*$/.exec(value)?.[0] ?? '';
  const core = value.trim();
  if (!core) return value;

  const exact = Object.hasOwn(FR, core) ? FR[core] : undefined;
  if (exact !== undefined) return `${leading}${exact}${trailing}`;

  for (const [pattern, replacement] of FR_PATTERNS) {
    if (pattern.test(core)) {
      return `${leading}${core.replace(pattern, replacement)}${trailing}`;
    }
  }
  return value;
}

