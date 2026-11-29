const idPattern = /^[\w-]{11}$/;
const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
const day = 86400000;

export function parseVideoId(input) {
  const value = input.trim();
  if (idPattern.test(value)) return value;
  try {
    const url = new URL(value);
    if (!(url.protocol === 'https:' || url.protocol === 'http:')) return null;
    const [, path, tail] = url.pathname.split('/');
    const id = url.hostname === 'youtu.be' ? path :
      youtubeHosts.has(url.hostname) && (path === 'watch' ? url.searchParams.get('v') :
        ['shorts', 'live', 'embed'].includes(path) ? tail : null);
    return typeof id === 'string' && idPattern.test(id) ? id : null;
  } catch {
    return null;
  }
}

export const primaryQuery = exp => exp.primaryQuery || exp.queries?.[0]?.q;
export const primaryResult = exp => {
  const q = primaryQuery(exp);
  return q && exp.results && Object.hasOwn(exp.results, q) ? exp.results[q] : undefined;
};

function elapsed(exp, now) {
  return Math.floor((now - Date.parse(exp.publishedAt)) / day);
}

export function dueChecks(exp, now = Date.now()) {
  if (!exp.videoId) return [];
  const days = elapsed(exp, now);
  const checks = exp.checks ?? {};
  return [3, 7].filter(target => days >= target && !checks['d' + target]).map(target => 'd' + target);
}

export function grade(views, band) {
  if (!Number.isFinite(views) || !Number.isFinite(band?.low) || !Number.isFinite(band?.high)) return null;
  if (views >= band.low && views <= band.high) return '적중';
  if (views >= band.low * 0.5 && views <= band.high * 1.5) return '근접';
  return '빗나감';
}

export async function processDue({ experiments, youtube, now = Date.now() }) {
  const due = experiments.map(exp => dueChecks(exp, now));
  const ids = [...new Set(experiments.filter((_, i) => due[i].length).map(exp => exp.videoId))];
  if (!ids.length) return experiments;
  const videos = new Map((await youtube.videos(ids)).map(video => [video.id, video]));
  const at = new Date(now).toISOString();
  return experiments.map((exp, i) => {
    if (!due[i].length) return exp;
    const video = videos.get(exp.videoId);
    const currentDay = elapsed(exp, now);
    const checks = { ...exp.checks };
    for (const key of due[i]) {
      if (!video) {
        checks[key] = { missing: true };
        continue;
      }
      const check = { views: video.views, at };
      if (currentDay > Number(key.slice(1))) check.dayN = currentDay;
      if (key === 'd7') check.grade = grade(video.views, primaryResult(exp)?.views);
      checks[key] = check;
    }
    return { ...exp, checks };
  });
}

export function rankHit(rank, actual) {
  return rank.outside ? actual === null || actual > 20 :
    Number.isFinite(actual) && actual >= rank.low && actual <= rank.high;
}

function countRates(experiments) {
  const views = { hit: 0, total: 0 };
  const rank = { hit: 0, total: 0 };
  for (const exp of experiments) {
    const check = exp.checks?.d7;
    if (!check || check.missing) continue;
    if (['적중', '근접', '빗나감'].includes(check.grade)) {
      views.total++;
      if (check.grade === '적중') views.hit++;
    }
    const band = primaryResult(exp)?.rank;
    if (band && (check.actualRank === null || Number.isSafeInteger(check.actualRank))) {
      rank.total++;
      if (rankHit(band, check.actualRank)) rank.hit++;
    }
  }
  return { views, rank };
}

function isAi(exp) {
  return exp.titleChoice ? exp.titleChoice === 'ai' : exp.aiTitles?.some(item => (item.title ?? item) === exp.chosenTitle);
}

export function hitRate(experiments) {
  return { ...countRates(experiments), byChoice: {
    ai: countRates(experiments.filter(isAi)), orig: countRates(experiments.filter(exp => !isAi(exp)))
  } };
}

export async function actualRank({ exp, youtube }) {
  const q = primaryQuery(exp);
  if (!q || !exp.videoId) return null;
  const results = await youtube.search(q, { max: 50, rankOnly: true });
  const index = results.findIndex(video => video.id === exp.videoId);
  return index === -1 ? null : index + 1;
}
