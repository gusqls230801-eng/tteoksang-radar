import { normalizeKeywords, titleTokens } from './text.js';

const dayMs = 86400000;
const average = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

const videoTitleTokens = ({ title = '' }) => titleTokens(title.replace(/#shorts(?![\p{L}\p{N}])/giu, ' '));

export function titleKeywords(video, words = normalizeKeywords([videoTitleTokens(video)])[0]) {
  const channelWords = new Set(titleTokens(video.channelTitle ?? ''));
  return words.filter(word => !channelWords.has(word)).sort((a, b) => b.length - a.length);
}

export function keywordVideos(videos) {
  const byWord = new Map();
  const sample = [...new Map(videos.map(video => [video.id, video])).values()];
  const keywords = normalizeKeywords(sample.map(videoTitleTokens));
  for (const [index, video] of sample.entries()) {
    for (const word of titleKeywords(video, keywords[index])) {
      if (!byWord.has(word)) byWord.set(word, []);
      byWord.get(word).push(video);
    }
  }
  return byWord;
}

export function buildSignal(videos, { now = Date.now(), maxNodes = 40, minCount = 2 } = {}) {
  const age = video => (now - Date.parse(video.publishedAt)) / dayMs;
  const nodes = [...keywordVideos(videos)]
    .filter(([, group]) => group.length >= Math.max(2, minCount))
    .sort(([a, left], [b, right]) => right.length - left.length || a.localeCompare(b, 'ko'))
    .slice(0, Math.max(0, Math.min(40, maxNodes)))
    .map(([k, group]) => {
      const withSubs = group.filter(video => Number.isFinite(video.subs) && video.subs >= 0);
      return {
        k, count: group.length,
        avgPerDay: average(group.filter(video => Number.isFinite(age(video)))
          .map(video => video.views / Math.max(1, age(video)))),
        avgRatio: average(withSubs.filter(video => video.subs > 0 && video.views > 0).map(video => video.views / video.subs)),
        smallRatio: average(withSubs.map(video => Number(video.subs < 100000))),
        recentRatio: group.filter(video => age(video) >= 0 && age(video) <= 7).length / group.length,
        videoIds: group.map(video => video.id)
      };
    });
  const memberships = nodes.map(node => new Set(node.videoIds));
  const edges = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const w = nodes[j].videoIds.filter(id => memberships[i].has(id)).length;
      if (w >= 2) edges.push({ a: nodes[i].k, b: nodes[j].k, w });
    }
  }
  return { nodes, edges, sample: new Set(videos.map(video => video.id)).size, estimated: true };
}

export function diffObservation(prev, cur) {
  return Object.fromEntries(Object.entries(cur.counts).map(([k, count]) => {
    const known = prev && Object.hasOwn(prev.counts, k);
    return [k, { delta: prev ? count - (known ? prev.counts[k] : 0) : null, isNew: Boolean(prev && !known) }];
  }));
}
