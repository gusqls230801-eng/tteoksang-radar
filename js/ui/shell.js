import { button, el } from '../dom.js';
import { routeQuery } from '../core/discovery.js';
import { svg } from './charts.js';

const paths = {
  menu: 'M4 6h16M4 12h16M4 18h16',
  radar: 'M12 12l7-7M19.8 9A8.5 8.5 0 1 1 15 4.2M15.8 11A4 4 0 1 1 12 8m0 4h.01',
  home: 'm3 10 9-7 9 7v10H3zM9 20v-6h6v6',
  watch: 'm12 3 2.7 5.7L21 10l-4.6 4.5L17.5 21 12 18l-5.5 3 1.1-6.5L3 10l6.3-1.3z',
  trending: 'M3 19h18M5 15l5-5 4 3 6-8m-6 0h6v6',
  signal: 'm6 6 12 3m0 2-6 7M6 8l5 10M4 6a2 2 0 1 0 4 0 2 2 0 0 0-4 0m12 4a2 2 0 1 0 4 0 2 2 0 0 0-4 0m-6 10a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  channel: 'M4 5h16v14H4zM9 15v-3m3 3V9m3 6v-4',
  lab: 'M9 4h6m-5 0v7l-6 8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1l-6-8V4M7 15h10',
  golden: 'm3 9 4-5h10l4 5-9 11zM3 9h18m-12 0 3 11 3-11',
  ledger: 'M6 3h12v18H6zM9 8h6m-6 4h6m-6 4h4',
  settings: 'M11 8a4 4 0 1 1 5 4L6 22H3v-3l8-8a4 4 0 0 1 0-3zm5-2h.01',
  more: 'M5 12h.01m7 0h.01m7 0h.01',
  theme: 'M20.5 15A9 9 0 0 1 9 3.5 9 9 0 1 0 20.5 15z',
  search: 'M15 15l5 5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z'
};

export function icon(name) {
  const node = svg('svg', { viewBox: '0 0 24 24', class: 'icon', fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
  node.append(svg('path', { d: paths[name] }));
  return node;
}

export function searchForm(onSearch, { hero = false } = {}) {
  const input = el('input', { type: 'search', placeholder: '영상 제목, 키워드 또는 @채널', required: true,
    ariaLabel: '영상 제목, 키워드 또는 채널' });
  const search = el('button', { type: 'submit', ariaLabel: '분석하기', className: hero ? 'primary' : 'search-submit' },
    hero ? '분석하기' : icon('search'));
  const form = el('form', { role: 'search', className: 'search-form' + (hero ? ' hero-search' : '') }, input, search);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const query = routeQuery(input.value);
    if (query.value) onSearch(query);
  });
  return form;
}

export function mountShell({ route, search, hasKey, connect, storage }) {
  const app = document.querySelector('#app');
  const side = document.querySelector('#sidebar');
  const mobile = document.querySelector('#mobile-nav');
  const more = document.querySelector('#mobile-more');
  const banner = document.querySelector('#sample-banner');

  const navButton = (page, label) => {
    const control = button(el('span', { className: 'nav-label' }, label), () => {
      more.hidden = true;
      moreButton.setAttribute('aria-expanded', 'false');
      route(page);
    }, { className: 'nav-link', ariaLabel: label, title: label });
    control.dataset.page = page;
    control.prepend(icon(page));
    return control;
  };

  const moreButton = button(el('span', { className: 'nav-label' }, '더보기'), () => {
    more.hidden = !more.hidden;
    moreButton.setAttribute('aria-expanded', String(!more.hidden));
  }, { className: 'nav-link', ariaControls: 'mobile-more', ariaExpanded: 'false' });
  moreButton.prepend(icon('more'));

  const group = (title, pages, className = '') => el('div', { className: 'nav-group ' + className },
    ...(title ? [el('span', { className: 'nav-heading' }, title)] : []),
    ...pages.map(([page, label]) => navButton(page, label)));
  side.append(group('', [['home', '홈'], ['watch', '관심 채널']]),
    group('분석', [['trending', '급상승 영상'], ['signal', '키워드 시그널'], ['channel', '채널 분석']]),
    group('예측', [['lab', '제목 실험실'], ['golden', '황금 키워드'], ['ledger', '채점 장부']]),
    group('', [['settings', '키·설정']], 'nav-bottom'));
  mobile.append(...[['home', '홈'], ['trending', '급상승'], ['lab', '실험실'], ['channel', '채널']]
    .map(([page, label]) => navButton(page, label)), moreButton);
  more.append(group('', [['watch', '관심 채널'], ['signal', '키워드 시그널'], ['golden', '황금 키워드'],
    ['ledger', '채점 장부'], ['settings', '키·설정']]));
  const tabs = [...document.querySelectorAll('[data-page]')];
  const collapse = button(icon('menu'), () => {
    const closed = document.body.classList.toggle('sidebar-collapsed');
    collapse.setAttribute('aria-expanded', String(!closed));
  }, { className: 'icon-button collapse', ariaLabel: '왼쪽 메뉴 접기 또는 펼치기', ariaExpanded: 'true', ariaControls: 'sidebar' });
  const brand = button(el('span', {}, '떡상 레이더'), () => route('home'), { className: 'brand' });
  brand.prepend(icon('radar'));
  const theme = button(icon('theme'), () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    storage.setItem('tt.theme', next);
    setTheme(next);
  }, { className: 'icon-button', ariaLabel: '다크 모드' });
  function setTheme(value) {
    document.documentElement.dataset.theme = value;
    theme.setAttribute('aria-pressed', String(value === 'dark'));
  }
  setTheme(storage.getItem('tt.theme') ?? 'light');

  const indicator = button('샘플 보기 중', () => route('settings'), { className: 'key-state' });
  banner.append(el('span', {}, '샘플 데이터(2026-11-29 수집)를 보고 있어요. 내 YouTube 키를 넣으면 실시간으로 바뀝니다.'),
    button('키 넣기', () => connect()));
  document.querySelector('#topbar').append(el('div', { className: 'top-brand' }, collapse, brand),
    searchForm(search), el('div', { className: 'top-tools' }, theme, indicator));

  function update() {
    const connected = Boolean(hasKey());
    indicator.textContent = connected ? '내 키 연결됨' : '샘플 보기 중';
    indicator.classList.toggle('sample', !connected);
    banner.hidden = connected;
  }
  update();
  return {
    update,
    show(page, node) {
      for (const tab of tabs) {
        if (tab.dataset.page === page) tab.setAttribute('aria-current', 'page');
        else tab.removeAttribute('aria-current');
      }
      moreButton.classList.toggle('current', Boolean(more.querySelector('[aria-current="page"]')));
      more.hidden = true;
      moreButton.setAttribute('aria-expanded', 'false');
      if (app.firstElementChild !== node) {
        app.replaceChildren(node);
        window.scrollTo(0, 0);
      }
      update();
    }
  };
}

export function createKeyDialog({ checkKey, saveKey, onConnected }) {
  const dialog = el('dialog', { className: 'key-dialog', ariaLabelledBy: 'connect-title' });
  const input = el('input', { type: 'password', required: true, autocomplete: 'off', spellcheck: false, autofocus: true });
  const status = el('p', { className: 'status', role: 'status' });
  const ok = el('button', { type: 'submit', className: 'primary' }, '확인');
  const cancel = button('취소', () => dialog.close());
  const form = el('form', { className: 'stack' },
    el('h2', { id: 'connect-title' }, '내 YouTube 키 넣기'),
    el('div', { className: 'key-help' },
      el('p', {}, '내 키로 최신 영상과 채널 정보를 가져옵니다.'),
      el('p', {}, 'Google Cloud에서 발급한 YouTube Data API 키를 입력하세요.'),
      el('p', {}, '키는 이 브라우저에 저장됩니다. 확인에는 1단위를 사용합니다.')),
    el('label', { className: 'field' }, 'YouTube Data API 키', input),
    status, el('div', { className: 'actions' }, ok, cancel));
  dialog.append(form);
  document.body.append(dialog);
  let pending;
  let generation = 0;
  const finish = result => {
    pending?.resolve(result);
    pending = undefined;
  };
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      generation++;
      input.value = '';
      finish(false);
    }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const key = input.value.trim();
    if (!key || ok.disabled) return;
    const id = generation;
    ok.disabled = true;
    status.textContent = '키를 확인하는 중…';
    try {
      await checkKey(key);
      if (id !== generation || !dialog.open) return;
      saveKey(key);
      const hasAction = pending?.resumeAction;
      finish(true);
      dialog.close();
      onConnected(hasAction);
    } catch (error) {
      if (id === generation) status.textContent = error.message;
    } finally {
      if (id === generation) ok.disabled = false;
    }
  });
  return (resumeAction = false) => {
    if (pending) return pending.promise;
    generation++;
    status.textContent = '';
    ok.disabled = false;
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    pending = { promise, resolve, resumeAction };
    dialog.showModal();
    return promise;
  };
}
