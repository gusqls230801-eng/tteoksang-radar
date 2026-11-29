import { resolveSuggestions } from '../api/suggest.js';
import { competition, estimateRank, estimateViews } from './score.js';
import { extractSeeds, normalizeQuery } from './text.js';

export const stringList = { type: 'ARRAY', items: { type: 'STRING' } };

function uniqueStrings(value) {
  return Array.isArray(value) ? [...new Set(value.filter(text => typeof text === 'string')
    .map(normalizeQuery).filter(Boolean))] : [];
}

export async function findQueries({ titles, suggest, gemini }) {
  const title = titles[0];
  let seeds = extractSeeds(title);
  if (gemini) {
    try {
      const data = await gemini.json('이 영상 제목의 핵심 검색 낱말을 최대 3개 뽑아 주세요. 제목: ' + JSON.stringify(title),
        { type: 'OBJECT', properties: { seeds: stringList }, required: ['seeds'] });
      const aiSeeds = uniqueStrings(data.seeds).slice(0, 3);
      if (aiSeeds.length) seeds = aiSeeds;
    } catch { /* 규칙으로 뽑은 낱말을 사용한다. */ }
  }

  const inputs = [...new Set([...seeds, ...seeds.flatMap((a, i) => seeds.slice(i + 1).map(b => a + ' ' + b))])];
  const { queries, source } = await resolveSuggestions(async () => {
    const suggestions = await Promise.allSettled(inputs.map(async q => suggest(q)));
    const found = new Map();
    for (const reply of suggestions) {
      if (reply.status !== 'fulfilled') continue;
      const appeared = new Set();
      reply.value.forEach((value, index) => {
        const q = normalizeQuery(value);
        if (!q || appeared.has(q)) return;
        appeared.add(q);
        const previous = found.get(q) ?? { q, count: 0, suggestRank: Infinity, source: 'suggest' };
        previous.count++;
        previous.suggestRank = Math.min(previous.suggestRank, index + 1);
        found.set(q, previous);
      });
    }
    return [...found.values()].sort((a, b) => b.count - a.count || a.suggestRank - b.suggestRank)
      .slice(0, 5).map(({ q, suggestRank, source }) => ({ q, suggestRank, source }));
  }, gemini && (async () => {
    const data = await gemini.json('한국 유튜브 시청자가 입력할 법한 검색어를 최대 5개 추정해 주세요. 제목: ' + JSON.stringify(title),
      { type: 'OBJECT', properties: { queries: stringList }, required: ['queries'] });
    return uniqueStrings(data.queries).slice(0, 5).map(q => ({ q, suggestRank: null, source: 'ai' }));
  }));
  return source === 'manual' ? Object.assign([], { needManual: true }) : queries;
}

export async function runExperiment({ titles, subs, format, queries, youtube, now = Date.now() }) {
  const entries = [];
  for (const q of new Set(queries.map(query => normalizeQuery(query.q)).filter(Boolean))) {
    const raw = await youtube.search(q);
    const filtered = raw.filter(video => format === 'shorts' ? video.durationSec <= 60 : video.durationSec > 60);
    const results = filtered.length >= 5 ? filtered : raw;
    const ranks = Object.fromEntries(titles.map(title => [title, estimateRank({ results, title, query: q, subs, now })]));
    entries.push([q, { results, competition: competition(results, now), ranks, views: estimateViews({ results, subs, now }) }]);
  }
  return { perQuery: Object.fromEntries(entries), estimated: true };
}
