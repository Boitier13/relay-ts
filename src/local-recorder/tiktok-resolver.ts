/**
 * Experimental public-live adapter. It is not wired into the fixture lab server.
 * It never reads BLR configuration, cookies, or yt-dlp's user configuration.
 * Use only where access and the platform's applicable terms permit it.
 */
import { isIP } from 'node:net';
import { isAudioOnly, isH264Format, normalizeTikTokUrl, type TikTokFormat, type TikTokInfo } from '../core/source/tiktok.js';
import { runCommand } from '../utils/process.js';
import type { MediaSource, Quality } from './experimental.js';

interface Candidate { format: TikTokFormat; width: number | null; height: number; shortSide: number; audioKnown: boolean }

function dimensions(format: TikTokFormat): { width: number | null; height: number; shortSide: number } | null {
  const valid = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 16384;
  const resolution = typeof format.resolution === 'string' ? /^(\d+)\s*x\s*(\d+)$/.exec(format.resolution) : null;
  const width = valid(format.width) ? format.width : resolution && valid(Number(resolution[1])) ? Number(resolution[1]) : null;
  const height = valid(format.height) ? format.height : resolution && valid(Number(resolution[2])) ? Number(resolution[2]) : null;
  if (height === null) return null;
  // When width is absent, height is an upper bound on the shorter dimension.
  return { width, height, shortSide: width === null ? height : Math.min(width, height) };
}

function safeHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 8192) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && !url.username && !url.password && (!url.port || url.port === '443')
      && host !== 'localhost' && !host.endsWith('.localhost') && isIP(host.replace(/^\[|\]$/g, '')) === 0
      && host.includes('.');
  } catch { return false; }
}

/** Candidate metadata is not proof that packets exist or the resolution is correct. */
export function selectPublicLiveInput(info: TikTokInfo, quality: Quality): MediaSource {
  if (!info || typeof info !== 'object' || (info.is_live !== true && info.live_status !== 'is_live')
    || info.is_live === false || ['not_live', 'not_started', 'post_live', 'was_live'].includes(info.live_status ?? '')) {
    throw new Error('Impossible de confirmer un live en cours.');
  }
  const target = quality === '360p' ? 360 : quality === '480p' ? 480 : 0;
  if (!target) throw new Error('Qualité invalide.');
  const formats = Array.isArray(info.formats) ? info.formats : [];
  const candidates: Candidate[] = [];
  for (const format of formats) {
    if (!format || typeof format !== 'object' || !safeHttpsUrl(format.url) || isAudioOnly(format)
      || String(format.acodec ?? '').toLowerCase() === 'none') continue;
    const size = dimensions(format);
    if (!size || size.shortSide > target) continue;
    const codec = String(format.acodec ?? '').trim().toLowerCase();
    candidates.push({ format, ...size, audioKnown: Boolean(codec && codec !== 'unknown') });
  }
  // Strict ceiling, including portrait streams; never silently choose a larger stream.
  // Prefer higher allowed resolution, then declared audio and H.264 for compatibility.
  candidates.sort((a, b) => b.shortSide - a.shortSide || Number(b.audioKnown) - Number(a.audioKnown)
    || Number(isH264Format(b.format)) - Number(isH264Format(a.format)) || Number(b.format.tbr ?? 0) - Number(a.format.tbr ?? 0));
  const chosen = candidates[0];
  if (!chosen) throw new Error('Aucun flux de résolution compatible avec audio potentiel.');
  return { input: chosen.format.url! };
}

export interface TikTokResolverOptions {
  ytdlp: string;
  timeoutMs?: number;
  runner?: typeof runCommand;
}

/** Resolve only on an explicit user request, without monitoring or fallbacks. */
export function createPublicTikTokResolver(options: TikTokResolverOptions): (handle: string, quality: Quality) => Promise<MediaSource> {
  return async (handle, quality) => {
    if (!/^[a-z0-9._]{1,24}$/.test(handle) || handle === '.' || handle === '..') throw new Error('Pseudo invalide.');
    if (quality !== '360p' && quality !== '480p') throw new Error('Qualité invalide.');
    const args = ['--ignore-config', '--no-cache-dir', '--dump-single-json', '--no-warnings', '--no-playlist',
      '--no-progress', '--no-check-formats', '--socket-timeout', '15', '--retries', '1', normalizeTikTokUrl(handle)];
    let result: Awaited<ReturnType<typeof runCommand>>;
    try {
      result = await (options.runner ?? runCommand)(options.ytdlp, args, { timeoutMs: options.timeoutMs ?? 45_000, maxOutputBytes: 4 * 1024 * 1024, windowsHide: true });
    } catch { throw new Error('Résolution du live impossible.'); }
    if (result.code !== 0) throw new Error('Résolution du live impossible.');
    let info: TikTokInfo;
    try { info = JSON.parse(result.stdout) as TikTokInfo; }
    catch { throw new Error('Réponse du résolveur illisible.'); }
    return selectPublicLiveInput(info, quality);
  };
}
