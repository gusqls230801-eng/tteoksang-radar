import { obsDelta } from './channel.js';

export const channelLimit = 30;
export const observationInterval = 6 * 3600000;
export const observationRetention = 365 * 86400000;

export function assertChannelCapacity(existing, incoming) {
  const ids = new Set(existing);
  if (new Set([...ids, ...incoming]).size > Math.max(channelLimit, ids.size)) {
    throw new Error('관심 채널은 최대 30개까지 저장할 수 있습니다.');
  }
}

export function unfileChannels(channels, folderId) {
  return channels.filter(channel => channel.folderId === folderId).map(channel => ({ ...channel, folderId: null }));
}

export async function observeChannels({ db, youtube, now = Date.now() }) {
  await db.pruneChannelObservations(now);
  const [channels, observations] = await Promise.all([db.all('channels'), db.all('channelObs')]);
  const latest = new Map();
  for (const { channelId, at } of observations) {
    const time = Date.parse(at);
    if (time <= now && time > (latest.get(channelId) ?? -Infinity)) latest.set(channelId, time);
  }
  const due = channels.filter(({ id, lastCheckedAt }) => {
    const checked = Date.parse(lastCheckedAt);
    const last = Math.max(checked <= now ? checked : -Infinity, latest.get(id) ?? -Infinity);
    return now - last >= observationInterval;
  });
  if (!due.length) return { observed: 0, unavailable: 0 };
  const stats = new Map((await youtube.channelStats(due.map(({ id }) => id))).map(channel => [channel.id, channel]));
  const checks = due.map(({ id }) => [id, stats.get(id)]);
  await db.recordChannelChecks(checks, new Date(now).toISOString());
  const observed = checks.filter(([, result]) => result).length;
  return { observed, unavailable: due.length - observed };
}

export function watchSummary(channel, observations, now = Date.now()) {
  const history = observations.filter(({ channelId, at }) => channelId === channel.id && Date.parse(at) <= now)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return {
    history,
    latest: history.at(-1),
    first: history[0],
    delta: obsDelta(history, now),
    status: channel.unavailable ? '확인 불가' : history.length ? '' : '관측 대기'
  };
}
