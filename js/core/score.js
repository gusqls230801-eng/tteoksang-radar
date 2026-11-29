import { containsQuery } from './text.js';

const day = 86400000;
const validSubs = video => !video.hiddenSubscriberCount && Number.isFinite(video.subs) && video.subs > 0;
const similar = (video, subs) => validSubs(video) && video.subs >= subs * 0.3 && video.subs <= subs * 3;

function quantile(values, fraction) {
  if (!values.length) return null;
  const index = (values.length - 1) * fraction;
  const lower = Math.floor(index);
  return values[lower] + (values[Math.ceil(index)] - values[lower]) * (index - lower);
}

export function competition(results, now = Date.now()) {
  const views = results.map(video => video.views).filter(Number.isFinite).sort((a, b) => a - b);
  const known = results.filter(validSubs);
  const median = quantile(views, 0.5) ?? 0;
  const bigRatio = known.filter(video => video.subs >= 100000).length / (known.length || 1);
  const recentRatio = results.filter(video => {
    const age = now - Date.parse(video.publishedAt);
    return age >= 0 && age <= 30 * day;
  }).length / (results.length || 1);
  const smallOutlier = known.some(video => video.subs < 100000 && video.views / video.subs >= 3);
  const pressure = 0.6 * bigRatio + 0.4 * Math.min(1, Math.log10(1 + median) / 5);
  return { median, bigRatio, recentRatio, smallOutlier, level: pressure >= 0.65 ? '상' : pressure >= 0.35 ? '중' : '하' };
}

export function estimateRank({ results, title, query, subs }) {
  const peers = results.slice(0, 20).map((video, i) => ({ video, rank: i + 1 }))
    .filter(({ video }) => similar(video, subs));
  const basis = peers.map(({ video, rank }) => ({ ...video, rank }));
  if (!peers.length) return { low: 21, high: null, mid: 21, firstPage: '하', outside: true, basis, estimated: true };
  const center = Math.round(quantile(peers.map(peer => peer.rank), containsQuery(title, query) ? 0.25 : 0.75));
  const low = Math.max(1, center - 3);
  const high = Math.min(20, center + 3);
  return { low, high, mid: (low + high) / 2, firstPage: high <= 5 ? '상' : low <= 5 ? '중' : '하',
    outside: false, basis, estimated: true };
}

export function estimateViews({ results, subs }) {
  const valid = results.slice(0, 20).filter(video => validSubs(video) && Number.isFinite(video.views) && video.views > 0);
  const peers = valid.filter(video => similar(video, subs));
  const thin = peers.length < 3;
  const basis = thin ? valid : peers;
  const ratios = basis.map(video => video.views / video.subs).sort((a, b) => a - b);
  const low = ratios.length ? Math.floor(subs * quantile(ratios, 0.25)) : null;
  const high = ratios.length ? Math.ceil(subs * quantile(ratios, 0.75)) : null;
  return { low: Number.isFinite(low) ? low : null, high: Number.isFinite(high) ? high : null,
    thin, basis, estimated: true };
}

export function compareTitles(orig, cand) {
  const reasons = [];
  if (cand.mobileCut || !Number.isFinite(orig.rankMid) || !Number.isFinite(cand.rankMid) ||
      cand.rankMid > orig.rankMid || cand.suggestHits < orig.suggestHits) return { better: false, reasons };
  if (cand.rankMid < orig.rankMid) reasons.push('예상 순위 중앙값 개선');
  if (cand.suggestHits > orig.suggestHits) reasons.push('자동완성 검색어 포함 증가');
  return { better: reasons.length > 0, reasons };
}
