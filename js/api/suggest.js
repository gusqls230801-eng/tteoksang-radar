let sequence = 0;

export class SuggestError extends Error {
  constructor() {
    super('유튜브 자동완성을 불러오지 못했습니다.');
  }
}

function appendScript(url, fail) {
  const script = document.createElement('script');
  script.src = url.href;
  script.referrerPolicy = 'no-referrer';
  script.onerror = fail;
  document.head.append(script);
  return () => script.remove();
}

export function createSuggest({ loadScript = appendScript, timeoutMs = 5000 } = {}) {
  return q => new Promise((resolve, reject) => {
    const name = '__ttSuggest' + ++sequence;
    const url = new URL('https://suggestqueries.google.com/complete/search');
    url.search = new URLSearchParams({ client: 'youtube', ds: 'yt', hl: 'ko', gl: 'KR', ie: 'utf-8', oe: 'utf-8', q, callback: name });
    let done = false;
    let cleanup;
    function finish(callback, value) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      delete globalThis[name];
      cleanup?.();
      callback(value);
    }
    const fail = () => finish(reject, new SuggestError());
    const timer = setTimeout(fail, timeoutMs);
    globalThis[name] = data => {
      const rows = Array.isArray(data?.[1]) ? data[1] : [];
      const queries = rows.map(row => Array.isArray(row) ? row[0] : row)
        .filter(row => typeof row === 'string' && row.trim());
      finish(resolve, queries);
    };
    try {
      cleanup = loadScript(url, fail);
      if (done) cleanup?.();
    } catch {
      fail();
    }
  });
}

export async function resolveSuggestions(find, ai) {
  try {
    const queries = await find();
    if (queries.length) return { queries, source: 'suggest' };
  } catch { /* 자동완성 연결 실패에도 실험을 계속할 수 있다. */ }
  try {
    const queries = await ai?.();
    if (queries?.length) return { queries, source: 'ai' };
  } catch { /* AI가 실패하면 직접 입력으로 진행한다. */ }
  return { queries: [], source: 'manual' };
}
