import { demandScale, goldenScore } from '../core/discovery.js';
import { koCount } from '../core/format.js';
import { competition } from '../core/score.js';
import { normalizeQuery } from '../core/text.js';
import { button, el, percent, statusLine } from '../dom.js';
import { chart, chartLabels, svg } from '../ui/charts.js';
import { empty, errorBox, sampleMark, sectionTitle, skeleton, videoGrid, why } from '../ui/components.js';

function scatter(rows, select) {
  const root = chart('0 0 580 295', '대형 채널 비율과 상위 조회 중앙값 산점도');
  root.setAttribute('role', 'group');
  const labels = chartLabels(root, 580, 295);
  const radii = rows.map(row => 9 + 3 * Math.sqrt(row.smallOutlier));
  const inset = Math.max(20, ...radii) + 2;
  const left = Math.max(78, inset), top = Math.max(44, inset + 12);
  const width = 580 - left - inset - 18, height = 235 - top;
  const middleX = left + width / 2, middleY = top + height / 2;
  root.append(svg('rect', { x: left, y: top, width, height, rx: 7, class: 'chart-track' }),
    svg('rect', { x: left, y: top, width: width / 2, height: height / 2, rx: 7, class: 'golden-zone' }),
    svg('line', { x1: middleX, x2: middleX, y1: top, y2: top + height, class: 'observation-grid' }),
    svg('line', { x1: left, x2: left + width, y1: middleY, y2: middleY, class: 'observation-grid' }));
  labels.add('황금 · 수요↑ 경쟁↓', left + 12, top + 28, 'label-start');
  labels.add('수요 · 상위 조회 중앙값 (로그)', left, 10, 'label-start');
  labels.add('경쟁 · 대형 채널 비율', middleX, 285);
  for (const k of [0, .5, 1]) labels.add(percent(k), left + width * k, 258);
  for (const power of [0, 2, 4, 6, 7]) {
    labels.add(power ? koCount(10 ** power) : '0', left, top + height * (1 - power / 7), 'label-end');
  }
  for (const [index, row] of rows.entries()) {
    const r = radii[index];
    const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
    const x = clamp(left + width * row.bigRatio, left + r + 2, left + width - r - 2);
    const y = clamp(top + height * (1 - demandScale(row.median)), top + r + 2, top + height - r - 2);
    const group = svg('g', { class: 'plot-point', tabindex: 0, role: 'button', 'aria-label': row.q + ' · 황금 점수 ' + row.score });
    group.append(svg('title', {}, row.q), svg('circle', { cx: x, cy: y, r, class: 'chart-accent' }));
    labels.add(String(index + 1), x, y, 'plot-number');
    group.addEventListener('click', () => select(row));
    group.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(row); }
    });
    root.append(group);
  }
  return labels.node;
}

function summarize(q, videos, now) {
  const smallOutlier = videos.filter(video => video.subs > 0 && video.subs < 100000 && video.views / video.subs >= 3).length;
  const metrics = { ...competition(videos, now), smallOutlier };
  return { q, videos, ...metrics, score: goldenScore(metrics) };
}

export function createGolden({ youtube, sample, getKey, requireKey, suggest, onExperiment }) {
  const seed = el('input', { type: 'search', required: true, placeholder: '예: 자취 요리', ariaLabel: '씨앗 낱말' });
  const expand = el('button', { type: 'submit', className: 'primary' }, '후보 찾기');
  const form = el('form', { className: 'actions' }, seed, expand);
  const status = statusLine();
  const candidates = el('div', { className: 'stack compact' });
  const results = el('div', { className: 'stack' });
  const detail = el('section', { className: 'stack', hidden: true, tabIndex: -1 });
  const node = el('section', { className: 'stack page' }, sectionTitle('황금 키워드'),
    el('section', { className: 'card stack' }, el('h3', {}, '씨앗 낱말'), form, status, candidates), results, detail);
  let options = [];
  let chosen = new Set();
  let liveRows;
  let busy = false;
  let candidateRequest = 0;
  let scanRequest = 0;

  function showDetail(row, isSample, now) {
    detail.hidden = false;
    detail.replaceChildren(sectionTitle(el('h2', {}, row.q, ...sampleMark(isSample)), button('이 키워드로 제목 실험', () => onExperiment(row.q))),
      videoGrid(row.videos, (video, index) => ({ rank: index + 1, now })));
    detail.focus();
  }

  function renderRows(rows, isSample, now) {
    detail.hidden = true;
    if (!rows.length) {
      results.replaceChildren(empty('검색 결과가 있는 키워드가 없습니다.'));
      return;
    }
    const select = row => showDetail(row, isSample, now);
    const labels = ['키워드', '수요', '경쟁', '작은 채널 떡상', '최근 30일', '황금 점수'];
    const body = rows.map((row, index) => el('tr', {},
      el('th', { scope: 'row' }, button((index + 1) + ' · ' + row.q, () => select(row), { className: 'quiet' })),
      ...[koCount(row.median) + '회', percent(row.bigRatio), row.smallOutlier + '개',
        percent(row.recentRatio), row.score + '점'].map(value => el('td', {}, value))));
    results.replaceChildren(el('section', { className: 'card stack' }, sectionTitle(el('h2', {}, '키워드 기회', ...sampleMark(isSample))),
      scatter(rows, select), el('small', {}, '원 크기 = 구독자 10만 미만이며 구독자의 3배 이상 조회된 영상 수.'),
      el('table', { className: 'signal-table golden-table' },
        el('thead', {}, el('tr', {}, ...labels.map(label => el('th', { scope: 'col' }, label)))), el('tbody', {}, ...body)),
      why('수요 40점(조회 중앙값 로그), 낮은 경쟁 35점(대형 채널 비율), 소형 채널 떡상 15점(최대 5개), 최근 30일 비율 10점.')));
  }

  function renderCandidates(focus) {
    const run = button('선택 키워드 분석', analyze, { className: 'primary', disabled: !chosen.size || busy });
    const buttons = options.map(q => button(q, () => {
      if (chosen.has(q)) chosen.delete(q);
      else if (chosen.size < 5) chosen.add(q);
      renderCandidates(q);
    }, { ariaPressed: String(chosen.has(q)), ariaDisabled: String(!chosen.has(q) && chosen.size >= 5), disabled: busy }));
    candidates.replaceChildren(...(options.length ? [el('div', { className: 'chips' }, ...buttons),
      el('div', { className: 'actions' }, run, el('small', {}, chosen.size + '/5개 · 검색 ' + (chosen.size * 100) +
        '단위 (선택마다 100단위, 보강 별도, 당일 캐시 무료)'))] : []));
    if (focus) buttons[options.indexOf(focus)]?.focus();
  }

  async function analyze() {
    if (busy || !chosen.size) return;
    const queries = [...chosen];
    busy = true;
    renderCandidates();
    if (!await requireKey()) {
      busy = false;
      renderCandidates();
      return;
    }
    const id = ++scanRequest;
    detail.hidden = true;
    results.replaceChildren(skeleton());
    try {
      const rows = [];
      const errors = [];
      for (const q of queries) {
        try {
          const videos = await youtube.search(q);
          if (videos.length) rows.push(summarize(q, videos, Date.now()));
        } catch (error) { errors.push(errorBox(q + ' · ' + error.message)); }
      }
      if (id !== scanRequest) return;
      liveRows = rows.sort((a, b) => b.score - a.score);
      renderRows(liveRows, false, Date.now());
      results.append(...errors);
    } finally {
      busy = false;
      renderCandidates();
    }
  }

  async function expandSeed() {
    const q = normalizeQuery(seed.value);
    if (!q) return;
    const id = ++candidateRequest;
    expand.disabled = true;
    status.textContent = '자동완성 후보를 불러오는 중…';
    let suggestions = [];
    try {
      suggestions = await suggest(q);
      if (id === candidateRequest) status.textContent = suggestions.length ? '' : '자동완성 후보가 없어 씨앗 낱말을 표시합니다.';
    } catch {
      if (id === candidateRequest) status.textContent = '자동완성을 불러오지 못해 씨앗 낱말을 표시합니다.';
    } finally {
      if (id === candidateRequest) {
        options = [...new Set([q, ...suggestions.map(normalizeQuery)].filter(Boolean))].slice(0, 15);
        chosen = new Set([q]);
        renderCandidates();
        expand.disabled = false;
      }
    }
  }

  form.addEventListener('submit', event => { event.preventDefault(); expandSeed(); });
  return { node, setSeed(value) { seed.value = value; seed.focus(); expandSeed(); }, refresh() {
    if (!getKey()) {
      const now = Date.parse(sample.collectedAt);
      renderRows(Object.entries(sample.searches).map(([q, videos]) => summarize(q, videos, now))
        .sort((a, b) => b.score - a.score), true, now);
    } else if (liveRows) renderRows(liveRows, false, Date.now());
    else results.replaceChildren(empty('씨앗 낱말로 후보를 찾고 분석할 검색어를 선택하세요.'));
  } };
}
