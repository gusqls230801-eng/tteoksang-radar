import { keywordVideos } from './signal.js';
import { titleMetrics } from './text.js';

const dayMs = 86400000;
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const seoulTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Seoul', weekday: 'short', hour: '2-digit', hourCycle: 'h23'
});
const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

export function analyzeChannel({ channel, videos, now = Date.now() }) {
  const published = videos.map(video => ({ video, at: Date.parse(video.publishedAt) }))
    .filter(({ at }) => Number.isFinite(at) && at <= +now);
  const times = published.map(({ at }) => at);
  const byWeekday = Array(7).fill(0);
  const byHour = Array(24).fill(0);
  const byDayHour = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const at of times) {
    const parts = Object.fromEntries(seoulTime.formatToParts(at).map(({ type, value }) => [type, value]));
    const day = weekdays.indexOf(parts.weekday);
    const hour = Number(parts.hour);
    byWeekday[day]++;
    byHour[hour]++;
    byDayHour[day][hour]++;
  }
  const span = times.length > 1 ? Math.max(...times) - Math.min(...times) : 0;
  const shorts = videos.filter(video => video.durationSec > 0 && video.durationSec <= 60);
  const long = videos.filter(video => video.durationSec > 60);
  const views = videos.map(video => video.views);
  const medianViews = median(views);
  const metrics = videos.map(video => titleMetrics(video.title));
  return {
    perWeek: span > 0 ? (times.length - 1) * 7 * dayMs / span : 0,
    medianViews,
    medianRatio: Number.isFinite(channel.subs) && channel.subs > 0 ?
      median(views.filter(value => value > 0).map(value => value / channel.subs)) : null,
    shortsRatio: shorts.length / (shorts.length + long.length) || 0,
    shortsMedian: median(shorts.map(video => video.views)),
    longMedian: median(long.map(video => video.views)),
    hits: published.filter(({ video, at }) => video.views > 0 && video.views >= 3 * medianViews && now - at >= 3 * dayMs)
      .map(({ video }) => video).sort((a, b) => b.views - a.views),
    topPerDay: published.map(({ video, at }) => ({ video, daily: video.views / Math.max(1, (now - at) / dayMs) }))
      .sort((a, b) => b.daily - a.daily).slice(0, 5).map(({ video }) => video),
    titlePattern: {
      avgLen: mean(metrics.map(({ len }) => len)),
      numberRatio: mean(metrics.map(({ hasNumber }) => Number(hasNumber))),
      questionRatio: mean(metrics.map(({ isQuestion }) => Number(isQuestion))),
      topKeywords: [...keywordVideos(videos)].sort(([a, left], [b, right]) =>
        right.length - left.length || a.localeCompare(b, 'ko')).slice(0, 10).map(([k]) => k)
    },
    uploadTimes: { byWeekday, byHour },
    uploadHeatmap: byDayHour,
    sample: videos.length,
    estimated: true
  };
}

export function compareChannels(analyses) {
  const channelsByWord = new Map();
  for (const analysis of analyses) {
    for (const k of keywordVideos(analysis.hits).keys()) {
      channelsByWord.set(k, (channelsByWord.get(k) ?? 0) + 1);
    }
  }
  const sharedHitKeywords = [...channelsByWord].filter(([, count]) => count >= 2)
    .sort(([a, left], [b, right]) => right - left || a.localeCompare(b, 'ko')).map(([k]) => k);
  const rows = analyses.map(({ channel, perWeek, medianViews, medianRatio, shortsRatio, shortsMedian, longMedian, sample, hits }) => ({
    channel, perWeek, medianViews, medianRatio, shortsRatio, shortsMedian, longMedian, sample, hitCount: hits.length
  }));
  return { rows, sharedHitKeywords };
}

export function obsDelta(observations, now = Date.now()) {
  const [latest, previous] = observations.map(observation => ({ ...observation, time: new Date(observation.at).getTime() }))
    .filter(({ time }) => time <= +now).sort((a, b) => b.time - a.time);
  function difference(field) {
    if (!Number.isFinite(latest?.[field]) || !Number.isFinite(previous?.[field])) return null;
    const days = (latest.time - previous.time) / dayMs;
    const delta = latest[field] - previous[field];
    return { delta, perDay: days >= 1 ? delta / days : null };
  }
  return { subs: difference('subs'), views: difference('views') };
}
