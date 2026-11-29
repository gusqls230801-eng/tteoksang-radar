import { defaultModel, defaultModels } from '../api/gemini.js';
import { dailyLimit, searchLimit } from '../core/quota.js';
import { button, el, number, statusLine } from '../dom.js';
import { keysGuide } from './keys-guide.js';

export const youtubeKey = 'tt.ytKey';
export const geminiKey = 'tt.geminiKey';

export function createSettings({ db, preferences, quota, storage, youtube, gemini, onReady, onSaved, backup }) {
  const root = el('section', { className: 'stack page' });
  function refresh() {
    const form = el('form', { className: 'card stack' });
    const fields = el('fieldset', { className: 'stack' });
    const status = statusLine();
    const usage = el('div', { className: 'card stack' });
    const ytInput = el('input', { type: 'password', value: storage.getItem(youtubeKey) ?? '', autocomplete: 'off', spellcheck: false });
    const aiInput = el('input', { type: 'password', value: storage.getItem(geminiKey) ?? '', autocomplete: 'off', spellcheck: false });
    const model = el('select');
    const customModel = el('input', { value: preferences.model, maxLength: 100,
      pattern: String.raw`[A-Za-z0-9._\-]+`, spellcheck: false });
    const customField = field('Gemini 모델명 직접 입력', customModel);
    const modelStatus = el('small', { role: 'status' });
    let modelRequest = 0;
    let requestedKey;
    const region = el('input', { value: preferences.region, maxLength: 2, pattern: '[A-Za-z]{2}', required: true });
    const language = el('input', { value: preferences.language, maxLength: 10, pattern: '[A-Za-z]{2,3}(?:-[A-Za-z]{2,4})?', required: true });

    function field(label, input) {
      return el('label', { className: 'field' }, label, input);
    }

    function updateCustomField() {
      customModel.disabled = model.value !== '';
      customField.hidden = customModel.disabled;
    }

    function renderModels(models, selected = model.value) {
      const saved = preferences.model || defaultModel;
      const options = models.map(({ id, displayName }) => el('option', { value: id }, displayName));
      if (!models.some(({ id }) => id === saved)) options.unshift(el('option', { value: saved }, saved + ' (저장된 값)'));
      options.push(el('option', { value: '' }, '직접 입력…'));
      model.replaceChildren(...options);
      model.value = options.some(option => option.value === selected) ? selected : saved;
      updateCustomField();
    }

    async function loadModels(force = false) {
      const key = aiInput.value.trim();
      if (!force && key === requestedKey) return;
      requestedKey = key;
      const request = ++modelRequest;
      let models;
      if (key) {
        modelStatus.textContent = '모델 목록을 불러오는 중…';
        try { models = await gemini.listModels({ key, force }); } catch {}
      }
      if (request !== modelRequest) return;
      modelStatus.textContent = models?.length ? '' : '기본 목록';
      renderModels(models?.length ? models : defaultModels);
    }

    renderModels(defaultModels, preferences.model || defaultModel);
    model.addEventListener('change', updateCustomField);
    aiInput.addEventListener('change', () => loadModels());

    function refreshUsage() {
      const warning = quota.exceeded() ? 'YouTube API의 한도를 모두 사용했습니다. 오늘은 저장된 검색 결과를 이용할 수 있습니다.' :
        quota.blocked() ? '오늘 사용량이 ' + number(searchLimit) + '단위에 도달했습니다. 새 검색을 멈추고 저장된 결과를 사용합니다.' : '';
      usage.replaceChildren(el('h3', {}, '오늘 YouTube 사용량'),
        el('p', {}, number(quota.used()) + ' / ' + number(dailyLimit) + '단위 · 남은 실험 약 ' +
          number(quota.remainingExperiments()) + '회'),
        el('meter', { className: 'usage-meter', min: 0, max: dailyLimit, high: searchLimit, value: quota.used(),
          ariaLabel: '오늘 YouTube 사용량' }),
        el('small', {}, '이 브라우저의 요청을 집계하며 태평양 시간 자정에 초기화됩니다. 다른 곳에서 쓴 단위는 집계에 반영되지 않습니다.'),
        ...(warning ? [el('p', {}, warning)] : []));
    }

    function run(work) {
      return async event => {
        event?.preventDefault();
        if (fields.disabled) return;
        fields.disabled = true;
        status.textContent = '처리 중…';
        try {
          status.textContent = await work();
        } catch (error) {
          status.textContent = error.message || '설정을 변경하지 못했습니다.';
        } finally {
          fields.disabled = false;
          refreshUsage();
        }
      };
    }

    function clear(key, input, name) {
      storage.removeItem(key);
      input.value = '';
      updateReady();
      onSaved?.();
      status.textContent = name + ' 키를 지웠습니다.';
    }

    const ready = button('제목 실험실 열기', onReady);
    function updateReady() { ready.hidden = !storage.getItem(youtubeKey); }
    updateReady();
    fields.append(el('h3', {}, 'API 키'), field('YouTube Data API 키', ytInput),
      el('div', { className: 'actions' },
        button('키 확인', run(async () => {
          await youtube.checkKey(ytInput.value.trim());
          return 'YouTube 키를 확인했습니다. 키·설정 저장을 누르면 이 브라우저에 보관됩니다.';
        })),
        button('YouTube 키 지우기', () => clear(youtubeKey, ytInput, 'YouTube'))),
      field('Gemini API 키 (선택)', aiInput),
      button('Gemini 키 지우기', () => {
        clear(geminiKey, aiInput, 'Gemini');
        return loadModels();
      }),
      el('h3', {}, 'Gemini 모델'), field('Gemini 모델명', model),
      el('div', { className: 'actions' }, button('목록 새로고침', () => loadModels(true)), modelStatus),
      customField, el('h3', {}, '검색 기본값'),
      el('div', { className: 'form-grid' }, field('검색 지역 코드', region), field('검색 언어 코드', language)),
      el('div', { className: 'actions' }, el('button', { type: 'submit', className: 'primary' }, '키·설정 저장'), ready));
    form.append(fields);
    form.addEventListener('submit', run(async () => {
      const next = { model: (model.value || customModel.value.trim()) || defaultModel, region: region.value.trim().toUpperCase(),
        language: language.value.trim().toLowerCase() };
      await db.put('settings', 'preferences', next);
      Object.assign(preferences, next);
      for (const [key, input] of [[youtubeKey, ytInput], [geminiKey, aiInput]]) {
        const value = input.value.trim();
        if (value) storage.setItem(key, value);
        else storage.removeItem(key);
      }
      updateReady();
      onSaved?.();
      loadModels();
      return '키와 설정을 저장했습니다.';
    }));
    refreshUsage();
    root.replaceChildren(el('h2', {}, '키·설정'), form, status, usage, ...(backup ? [backup] : []), keysGuide(false));
    return loadModels();
  }
  return { node: root, refresh };
}
