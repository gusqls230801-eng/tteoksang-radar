import { stringList } from './experiment.js';
import { compareTitles, estimateRank } from './score.js';
import { containsQuery, extractSeeds, normalizeQuery, titleMetrics } from './text.js';

const rankBand = rank => rank.outside ? '20위 밖' : rank.low + '∼' + rank.high + '위';
const rankValue = value => value.toLocaleString('ko-KR', { maximumFractionDigits: 1 });

export async function suggestTitles({ exp, gemini, suggest }) {
  const original = exp.chosenTitle ?? exp.titles[0];
  const measured = exp.queries.filter(({ q }) => Object.hasOwn(exp.perQuery, q));
  const autocomplete = (exp.suggestions ?? exp.queries).filter(query => query.source === 'suggest');
  const patterns = measured.map(({ q }) => ({
    q, titles: exp.perQuery[q].results.slice(0, 10).map(({ title }) => ({
      ...titleMetrics(title), words: extractSeeds(title)
    }))
  }));
  const prompt = '한국어 유튜브 제목 후보 10개를 작성하세요. 상위 영상 제목을 그대로 베끼지 마세요. 원래 영상 주제를 유지하세요. ' +
    JSON.stringify({ 원래제목: original, 형식: exp.format, 검색어와자동완성순번: exp.suggestions ?? exp.queries, 상위제목패턴: patterns });
  const reply = await gemini.json(prompt, { type: 'OBJECT', properties: { titles: stringList }, required: ['titles'] });
  const seen = new Set([...exp.titles, original, ...measured.flatMap(({ q }) =>
    exp.perQuery[q].results.map(video => video.title))].map(normalizeQuery));

  function measure(title) {
    const ranks = measured.map(({ q }) => estimateRank({ results: exp.perQuery[q].results, title, query: q, subs: exp.subs }));
    const hits = autocomplete.filter(({ q }) => containsQuery(title, q));
    return { ranks, hits, suggestHits: hits.length, mobileCut: titleMetrics(title).mobileCut,
      rankMid: ranks.length && ranks.some(rank => !rank.outside)
        ? ranks.reduce((sum, rank) => sum + rank.mid, 0) / ranks.length : null };
  }

  const base = measure(original);
  const candidates = (Array.isArray(reply?.titles) ? reply.titles : []).slice(0, 10).flatMap(value => {
    if (typeof value !== 'string') return [];
    const title = value.trim();
    const normalized = normalizeQuery(title);
    if (!normalized || seen.has(normalized)) return [];
    seen.add(normalized);
    return [title];
  });
  const evaluated = await Promise.all(candidates.map(async title => {
    if (!measured.some(({ q }) => containsQuery(title, q))) {
      const seeds = extractSeeds(title);
      const lists = await Promise.allSettled(seeds.map(async seed => suggest(seed)));
      const q = lists.flatMap(list => list.status === 'fulfilled' ? list.value : []).map(normalizeQuery)
        .find(query => !measured.some(item => item.q === query) && containsQuery(title, query));
      if (q) return { newQuery: { title, q } };
    }

    const candidate = measure(title);
    const comparison = compareTitles(base, candidate);
    if (!comparison.better) return {};
    const reasons = [];
    if (candidate.rankMid < base.rankMid) {
      reasons.push('평균 순위 중앙값 ' + rankValue(base.rankMid) + '위(추정) → ' + rankValue(candidate.rankMid) + '위(추정)');
      measured.forEach(({ q }, i) => {
        if (candidate.ranks[i].mid < base.ranks[i].mid) {
          reasons.push(q + ' · ' + rankBand(base.ranks[i]) + '(추정) → ' + rankBand(candidate.ranks[i]) + '(추정)');
        }
      });
    }
    if (candidate.suggestHits > base.suggestHits) {
      reasons.push('자동완성 검색어 ' + base.suggestHits + '개 → ' + candidate.suggestHits + '개');
    }
    for (const { q, suggestRank } of candidate.hits.filter(hit => !base.hits.includes(hit))) {
      reasons.push('“' + q + '” 포함 · 자동완성 ' + suggestRank + '번째');
    }
    return { recommended: { title, reasons, rankMid: candidate.rankMid, suggestHits: candidate.suggestHits, estimated: true } };
  }));
  const recommended = evaluated.flatMap(item => item.recommended ?? [])
    .sort((a, b) => a.rankMid - b.rankMid || b.suggestHits - a.suggestHits).slice(0, 5);
  return { recommended, newQuery: evaluated.flatMap(item => item.newQuery ?? []), none: !recommended.length };
}
