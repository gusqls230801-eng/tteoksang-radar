import { parseVideoId } from './ledger.js';

const youtubeHost = /^(?:(?:www|m)\.)?youtube\.com$/i;

export function routeQuery(text) {
  const value = text.trim();
  if (/^(?:@[^/\s?#]+|(?:\/channel\/)?UC[\w-]+\/?)$/u.test(value)) return { page: 'channel', value };
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && youtubeHost.test(url.hostname) &&
      /^\/(?:@[^/]+|channel\/UC[\w-]+|user\/[^/]+|c\/[^/]+)(?:\/|$)/.test(url.pathname)) return { page: 'channel', value };
    if (parseVideoId(value)) return { page: 'ledger', value };
  } catch { /* 일반 검색 문구 */ }
  const isTitle = [...value].length >= 15 || (value.match(/\s/g)?.length ?? 0) >= 3;
  return { page: isTitle ? 'lab' : 'golden', value };
}

export function resolvePage(requested, { hasKey } = {}) {
  return requested;
}

export function risingChannels(videos) {
  const best = new Map();
  for (const video of videos) {
    const { channelId, channelTitle, subs, views } = video;
    if (!channelId || channelTitle?.endsWith(' - Topic') || video.hiddenSubscriberCount || !Number.isFinite(subs) || subs < 1000 ||
      !Number.isFinite(views) || views < 0) continue;
    const multiple = views / subs;
    if (!best.has(channelId) || best.get(channelId).multiple < multiple) {
      best.set(channelId, { channelId, channelTitle, subs, best: video, multiple });
    }
  }
  return [...best.values()].sort((a, b) => b.multiple - a.multiple);
}

const clamp = value => Math.min(1, Math.max(0, Number(value) || 0));
export const demandScale = median => clamp(Math.log10(1 + Math.max(0, median)) / 7);

export function goldenScore({ median, bigRatio, smallOutlier, recentRatio }) {
  return Math.round(40 * demandScale(median) + 35 * (1 - clamp(bigRatio)) +
    15 * clamp(smallOutlier / 5) + 10 * clamp(recentRatio));
}
