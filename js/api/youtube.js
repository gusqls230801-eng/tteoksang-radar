import { dailyLimit, ptDay } from '../core/quota.js';
import { normalizeQuery } from '../core/text.js';

const origin = 'https://www.googleapis.com';
const videoParts = 'snippet,statistics,contentDetails';
const videoId = /^[\w-]{11}$/;
const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
const messages = {
  key: 'YouTube 키가 올바른지, API 및 웹사이트 제한을 확인하세요.',
  quota: 'YouTube API의 오늘 한도를 모두 사용했습니다. 저장된 검색 결과를 이용할 수 있습니다.',
  blocked: '오늘은 새 검색을 할 수 없습니다. 저장된 검색 결과를 이용하세요.',
  request: 'YouTube 요청을 처리하지 못했습니다. 잠시 후 다시 시도하세요.'
};

export class YtError extends Error {
  constructor(code, message = messages[code]) {
    super(message);
    this.code = code;
  }
}

function durationSeconds(duration = '') {
  const parts = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(duration);
  return parts ? parts.slice(1).reduce((sum, part, i) => sum + Number(part ?? 0) * [86400, 3600, 60, 1][i], 0) : 0;
}

function subscribers(stat = {}) {
  if (stat.subscriberCount == null) return null;
  const count = Number(stat.subscriberCount);
  return stat.hiddenSubscriberCount || !Number.isFinite(count) || count < 0 ? null : count;
}

function parseChannel(input) {
  const value = input.trim();
  if (/^@[^/\s?#]+$/u.test(value)) return { forHandle: value };
  const direct = /^(?:\/channel\/)?(UC[\w-]+)\/?$/.exec(value);
  if (direct) return { id: direct[1] };
  try {
    const url = new URL(value);
    const [, section, id] = url.pathname.split('/');
    if (url.protocol === 'https:' && youtubeHosts.has(url.hostname)) {
      const handle = decodeURIComponent(section);
      if (/^@[^/\s?#]+$/u.test(handle)) return { forHandle: handle };
      if (section === 'channel' && /^UC[\w-]+$/.test(id)) return { id };
      if (section === 'user' && id) return { forUsername: decodeURIComponent(id) };
    }
  } catch { /* 주소 형식 오류는 아래에서 안내한다. */ }
  throw new YtError('request', '채널 주소 또는 @핸들을 확인하세요.');
}

function channelThumbnail(url) {
  try {
    const image = new URL(url);
    if (image.origin === 'https://yt3.ggpht.com') return image.href;
  } catch { /* 썸네일이 없는 채널은 제목만 표시한다. */ }
  return '';
}

function count(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function thumbnail(url, id) {
  try {
    const image = new URL(url);
    if (image.origin === 'https://i.ytimg.com') return image.href;
  } catch { /* API에 썸네일이 없으면 영상 ID로 구성한다. */ }
  return videoId.test(id) ? 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg' : '';
}

function toVideo(item, channels) {
  const snippet = item.snippet ?? {};
  const channel = channels.get(snippet.channelId);
  return { id: item.id, title: snippet.title ?? '', channelId: snippet.channelId,
    channelTitle: snippet.channelTitle ?? '', publishedAt: snippet.publishedAt,
    thumb: thumbnail(snippet.thumbnails?.medium?.url ?? snippet.thumbnails?.default?.url, item.id),
    views: count(item.statistics?.viewCount),
    subs: channel?.subs ?? null, channelThumb: channel?.thumb || null, categoryId: snippet.categoryId,
    durationSec: durationSeconds(item.contentDetails?.duration) };
}

export function createYoutube({ getKey, quota, cache, fetchImpl = globalThis.fetch, now = () => new Date(),
  getLocale = () => ({ region: 'KR', language: 'ko' }) }) {
  const inFlight = new Map();
  async function request(endpoint, params, units, key = getKey()) {
    if (!key) throw new YtError('key');
    if (quota.exceeded?.() || quota.used() + units > dailyLimit) throw new YtError('blocked');
    const url = new URL('/youtube/v3/' + endpoint, origin);
    url.search = new URLSearchParams({ ...params, key });
    quota.add(units);
    let response, data;
    try {
      response = await fetchImpl(url, { redirect: 'error', referrerPolicy: 'origin', signal: AbortSignal.timeout(15000) });
      data = await response.json();
    } catch {
      throw new YtError('request');
    }
    if (!response.ok) {
      const codes = [...(data.error?.errors ?? []), ...(data.error?.details ?? [])].map(error => error.reason);
      if (response.status === 403 && codes.some(code => ['quotaExceeded', 'dailyLimitExceeded'].includes(code))) {
        quota.markExceeded();
        throw new YtError('quota');
      }
      if ([400, 403].includes(response.status) && codes.some(code => ['keyInvalid', 'API_KEY_INVALID', 'API_KEY_HTTP_REFERRER_BLOCKED',
        'API_KEY_SERVICE_BLOCKED', 'accessNotConfigured', 'forbidden'].includes(code))) throw new YtError('key');
      throw new YtError('request');
    }
    return data.items ?? [];
  }

  function cached(key, load) {
    if (inFlight.has(key)) return inFlight.get(key);
    const pending = (async () => {
      const stored = await cache.get('cache', key);
      if (stored != null) return stored;
      const value = await load();
      await cache.put('cache', key, value);
      return value;
    })().finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
    return pending;
  }

  async function batch(endpoint, part, ids) {
    const items = [];
    const unique = [...new Set(ids.filter(Boolean))];
    for (let i = 0; i < unique.length; i += 50) {
      items.push(...await request(endpoint, { part, id: unique.slice(i, i + 50).join(',') }, 1));
    }
    return items;
  }

  async function enrich(items) {
    const channels = await batch('channels', 'snippet,statistics', items.map(item => item.snippet?.channelId));
    const byId = new Map(channels.map(item => [item.id, { subs: subscribers(item.statistics),
      thumb: channelThumbnail(item.snippet?.thumbnails?.default?.url ?? item.snippet?.thumbnails?.medium?.url) }]));
    return items.map(item => toVideo(item, byId));
  }

  return {
    search(query, { max = 20, rankOnly = false, recentDays } = {}) {
      const q = normalizeQuery(query);
      const { region, language } = getLocale();
      const maxResults = max === 50 ? 50 : 20;
      const requestedAt = now();
      const context = [ptDay(requestedAt), q, maxResults, region, language];
      if (recentDays) context.push(recentDays);
      const findIds = () => cached(JSON.stringify(['search-ids', ...context]), async () => {
        if (quota.blocked()) throw new YtError('blocked');
        const hits = await request('search', { part: 'snippet', q, maxResults,
          regionCode: region, relevanceLanguage: language, type: 'video',
          ...(recentDays ? { publishedAfter: new Date(+requestedAt - recentDays * 86400000).toISOString() } : {}) }, 100);
        return hits.map(hit => hit.id?.videoId).filter(Boolean);
      });
      if (rankOnly) return findIds().then(ids => ids.map(id => ({ id })));
      return cached(JSON.stringify(['search-videos', ...context]), async () => {
        const ids = await findIds();
        const videos = await enrich(await batch('videos', videoParts, ids));
        const indexed = new Map(videos.map(video => [video.id, video]));
        return ids.map(id => indexed.get(id)).filter(Boolean);
      });
    },
    async experimentSearches() {
      const { region, language } = getLocale();
      const latest = new Map();
      for (const [key, videos] of await cache.entries('cache')) {
        const [kind, date, q, max, cachedRegion, cachedLanguage, recentDays] = JSON.parse(key);
        if (kind !== 'search-videos' || max !== 20 || cachedRegion !== region || cachedLanguage !== language || recentDays) continue;
        if (!latest.has(q) || latest.get(q).date < date) latest.set(q, { date, videos });
      }
      return [...latest].map(([q, { videos }]) => ({ q, videos })).sort((a, b) => a.q.localeCompare(b.q, 'ko'));
    },
    async videos(ids) {
      return (await batch('videos', videoParts, ids)).map(item => toVideo(item, new Map()));
    },
    async channel(input) {
      const [item] = await request('channels', { part: 'snippet,statistics', ...parseChannel(input) }, 1);
      if (!item) throw new YtError('request', '채널을 찾을 수 없습니다.');
      return { id: item.id, title: item.snippet?.title ?? '', subs: subscribers(item.statistics),
        thumb: channelThumbnail(item.snippet?.thumbnails?.default?.url) };
    },
    async channelStats(ids) {
      return (await batch('channels', 'statistics', ids)).map(item => ({
        id: item.id, subs: subscribers(item.statistics), views: count(item.statistics?.viewCount),
        videoCount: count(item.statistics?.videoCount)
      }));
    },
    async channelUploads(channelRef, { max = 50 } = {}) {
      const ref = parseChannel(channelRef);
      const day = ptDay(now());
      const maxResults = Number.isFinite(max) ? Math.min(50, Math.max(1, Math.floor(max))) : 50;
      const detailKey = id => JSON.stringify(['channel-detail', day, id]);
      async function readChannel(params) {
        const [item] = await request('channels', { part: 'snippet,statistics,contentDetails', ...params }, 1);
        if (!item) throw new YtError('request', '채널을 찾을 수 없습니다.');
        return item;
      }
      const lookup = ref.forHandle ? ['channel-handle', ref.forHandle.toLowerCase()] : ['channel-username', ref.forUsername];
      const item = ref.id ? await cached(detailKey(ref.id), () => readChannel(ref)) :
        await cached(JSON.stringify([lookup[0], day, lookup[1]]), async () => {
          const resolved = await readChannel(ref);
          await cache.put('cache', detailKey(resolved.id), resolved);
          return resolved;
        });
      return cached(JSON.stringify(['channel-uploads', day, item.id, maxResults]), async () => {
        const channel = {
          id: item.id, title: item.snippet?.title ?? '',
          thumb: channelThumbnail(item.snippet?.thumbnails?.default?.url ?? item.snippet?.thumbnails?.medium?.url),
          subs: subscribers(item.statistics), views: count(item.statistics?.viewCount), videoCount: count(item.statistics?.videoCount)
        };
        const playlistId = item.contentDetails?.relatedPlaylists?.uploads;
        if (!playlistId || channel.videoCount === 0 && item.statistics?.videoCount === '0') return { channel, videos: [] };
        const ids = await cached(JSON.stringify(['channel-upload-ids', day, item.id, maxResults]), async () => {
          const entries = await request('playlistItems', { part: 'snippet,contentDetails,status', playlistId, maxResults }, 1);
          return [...new Set(entries.filter(entry => entry.status?.privacyStatus !== 'private' &&
            !['Private video', 'Deleted video'].includes(entry.snippet?.title))
            .map(entry => entry.contentDetails?.videoId ?? entry.snippet?.resourceId?.videoId)
            .filter(id => videoId.test(id)))].slice(0, maxResults);
        });
        const channels = new Map([[channel.id, channel]]);
        const available = await batch('videos', videoParts, ids);
        const byId = new Map(available.map(entry => [entry.id, toVideo(entry, channels)]));
        return { channel, videos: ids.map(id => byId.get(id)).filter(Boolean) };
      });
    },
    mostPopular(categoryId, { region = getLocale().region } = {}) {
      return cached(JSON.stringify([ptDay(now()), 'popular', region, categoryId ?? '']), async () => {
        const items = await request('videos', { part: videoParts, chart: 'mostPopular', regionCode: region, maxResults: 50,
          ...(categoryId ? { videoCategoryId: categoryId } : {}) }, 1);
        return enrich(items);
      });
    },
    async checkKey(key) {
      await request('videos', { part: 'id', chart: 'mostPopular', regionCode: getLocale().region, maxResults: 1 }, 1, key);
      return true;
    }
  };
}
