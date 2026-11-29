export function normalizeQuery(value) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

const stopWords = new Set([
  '진짜', '정말', '이렇게', '하는', '그리고', '이유',
  'ep', 'feat', 'ft', 'official', 'mv', 'live', 'the', 'a', 'an', 'of', 'to', 'in', 'on',
  'and', 'for', 'with', 'tell', 'vs', 'full', 'ver'
]);
const particle = /(?:에서|으로|은|는|이|가|을|를|의|에|로|와|과|도|만)$/u;
const seedParticle = /(?:에서|으로|은|는|을|를)$/u;

function isKeyword(word) {
  return word.length >= 2 && !/^[a-z]{1,2}$|^\p{N}|(?:을까|일까|했나요|할까요)$/u.test(word) && !stopWords.has(word);
}

export function titleTokens(title) {
  const words = normalizeQuery(title).match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.filter(isKeyword);
}

export function normalizeKeywords(titleTokenLists) {
  const sample = new Set(titleTokenLists.flat());
  return titleTokenLists.map(words => [...new Set(words.map(word => {
    const stem = word.replace(particle, '');
    return sample.has(stem) ? stem : word;
  }))]);
}

export function extractSeeds(title, max = 3) {
  const seeds = titleTokens(title)
    .map(word => word.replace(seedParticle, suffix => word.length - suffix.length >= 2 ? '' : suffix))
    .filter(isKeyword);
  return [...new Set(seeds)].sort((a, b) => b.length - a.length).slice(0, max);
}

export function titleMetrics(title) {
  const len = [...title].length;
  return { len, hasNumber: /\p{N}/u.test(title), isQuestion: /[?？]|(?:나요|까요|을까|일까|인가)\s*$/.test(title),
    mobileCut: len > 42 };
}

export function containsQuery(title, query) {
  const normalized = normalizeQuery(query);
  const text = normalizeQuery(title);
  return Boolean(normalized) && normalized.split(' ').every(word => text.includes(word));
}
