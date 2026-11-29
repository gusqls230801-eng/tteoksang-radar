export const defaultModel = 'gemini-3.8-flash';
export const defaultModels = [
  { id: defaultModel, displayName: 'Gemini 3.8 Flash' },
  { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash' },
  { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro' }
];

const origin = 'https://generativelanguage.googleapis.com';
const dayMs = 86400000;

export class GeminiError extends Error {
  constructor(code) {
    super(code === 'key' ? 'Gemini 키를 등록하거나 키 설정을 확인하세요.' :
      'Gemini 응답을 처리하지 못했습니다. 모델명과 키를 확인하거나 잠시 후 다시 시도하세요.');
    this.code = code;
  }
}

export function createGemini({ getKey, getModel = () => defaultModel, cache, now = Date.now, fetchImpl = globalThis.fetch }) {
  let latest;
  const pendingLists = new Map();

  async function modelPages(key) {
    const models = new Map();
    const pageTokens = new Set();
    const url = new URL('/v1beta/models', origin);
    url.search = new URLSearchParams({ key, pageSize: '1000' });
    const options = { method: 'GET', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000) };
    try {
      do {
        const response = await fetchImpl(new URL(url), options);
        if (response.status === 403) throw new GeminiError('key');
        if (!response.ok) throw new GeminiError('request');
        const { models: page = [], nextPageToken } = await response.json();
        for (const { name, displayName, supportedGenerationMethods } of page) {
          if (!name?.startsWith('models/gemini-') || !supportedGenerationMethods?.includes('generateContent')) continue;
          if (/(?:^|-)(?:tts|image|embedding|live|audio)(?:-|$)/.test(name.slice('models/'.length))) continue;
          const id = name.slice('models/'.length);
          models.set(id, { id, displayName: displayName || id });
        }
        if (!nextPageToken) break;
        if (pageTokens.has(nextPageToken)) throw new GeminiError('request');
        pageTokens.add(nextPageToken);
        url.searchParams.set('pageToken', nextPageToken);
      } while (true);
      return [...models.values()];
    } catch (error) {
      if (error instanceof GeminiError) throw error;
      throw new GeminiError('request');
    }
  }

  async function readModels(key, force) {
    const fresh = record => record && now() - record.at < dayMs;
    if (!force && latest?.key === key && fresh(latest)) return latest.models;
    let cacheKey;
    try {
      if (cache && globalThis.crypto?.subtle) {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
        const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        cacheKey = JSON.stringify(['gemini-models', fingerprint]);
        if (!force) {
          const saved = await cache.get('cache', cacheKey);
          if (fresh(saved)) {
            latest = { key, ...saved };
            return saved.models;
          }
        }
      }
    } catch {
      // Keep model selection usable when browser storage is unavailable.
    }
    const models = await modelPages(key);
    const record = { at: +now(), models };
    latest = { key, ...record };
    if (cacheKey) {
      try { await cache.put('cache', cacheKey, record); } catch {}
    }
    return models;
  }

  return {
    async listModels({ key = getKey(), force = false } = {}) {
      if (!key) throw new GeminiError('key');
      const pending = pendingLists.get(key);
      if (pending && (!force || pending.force)) return pending.promise;
      const promise = pending ? pending.promise.catch(() => {}).then(() => readModels(key, force)) : readModels(key, force);
      pendingLists.set(key, { force, promise });
      try {
        return await promise;
      } finally {
        if (pendingLists.get(key)?.promise === promise) pendingLists.delete(key);
      }
    },
    async json(prompt, schema) {
      const key = getKey();
      if (!key) throw new GeminiError('key');
      const model = encodeURIComponent(getModel() || defaultModel);
      try {
        const response = await fetchImpl(new URL('/v1beta/models/' + model + ':generateContent',
          origin), {
          method: 'POST', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000),
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', responseSchema: schema } })
        });
        if (response.status === 403) throw new GeminiError('key');
        if (!response.ok) throw new GeminiError('request');
        const data = await response.json();
        return JSON.parse(data.candidates[0].content.parts.map(part => part.text ?? '').join(''));
      } catch (error) {
        if (error instanceof GeminiError) throw error;
        throw new GeminiError('request');
      }
    }
  };
}
