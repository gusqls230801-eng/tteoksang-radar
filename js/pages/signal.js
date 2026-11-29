import { forceLayout } from '../core/layout.js';
import { buildSignal, diffObservation, keywordVideos } from '../core/signal.js';
import { normalizeQuery } from '../core/text.js';
import { button, el, number, percent, statusLine } from '../dom.js';
import { multiple } from '../core/format.js';
import { bar, chartLabels, svg } from '../ui/charts.js';
import { chips, errorBox, regions, sampleMark, skeleton, videoGrid } from '../ui/components.js';
import { categories, trendingItems } from './trending.js';

const dayMs = 86400000;
const graphWidth = 820;
const graphHeight = 480;
const ratio = multiple;
const deltaLabel = ({ delta, isNew }) => delta === null ? '첫 관측' :
  isNew ? '↑ 신규' : (delta > 0 ? '↑ +' : delta < 0 ? '↓ ' : '') + number(delta);

function select(options) {
  return el('select', {}, ...options.map(([value, label]) => el('option', { value }, label)));
}

function drawGraph(signal, seed, onSelect) {
  const coordinates = new Map(forceLayout(signal.nodes, signal.edges, {
    width: graphWidth, height: graphHeight, seed
  }).map(point => [point.k, point]));
  const labelGutter = 48;
  const graph = svg('svg', { viewBox: '0 ' + -labelGutter + ' ' + graphWidth + ' ' + (graphHeight + labelGutter),
    class: 'signal-graph', 'aria-label': '키워드 연결망' });
  const labels = chartLabels(graph, graphWidth, graphHeight + labelGutter);
  const links = signal.edges.map(({ a, b, w }) => {
    const start = coordinates.get(a);
    const end = coordinates.get(b);
    const line = svg('line', { x1: start.x, y1: start.y, x2: end.x, y2: end.y,
      class: 'signal-edge', 'stroke-width': Math.min(8, w) });
    graph.append(line);
    return { a, b, line };
  });
  function highlight(word) {
    graph.classList.toggle('highlighted', Boolean(word));
    for (const { a, b, line } of links) line.classList.toggle('linked', a === word || b === word);
  }
  for (const { k, count, avgRatio } of signal.nodes) {
    const { x, y } = coordinates.get(k);
    const radius = Math.min(26, 8 + 3 * Math.sqrt(count));
    const hue = 160 - 130 * Math.min(1, (avgRatio ?? 0) / 5);
    const group = svg('g', { tabindex: '0', role: 'button', 'aria-label': k + ' 영상 ' + count + '개' });
    group.append(svg('title', {}, k), svg('circle', { cx: x, cy: y, r: radius,
      fill: avgRatio === null ? '#ccd6d2' : 'hsl(' + hue + ' 68% 70%)' }));
    const label = labels.add(k, x, y - radius + labelGutter, 'graph-label');
    for (const target of [group, label]) {
      target.addEventListener('click', () => onSelect(k));
      target.addEventListener('pointerenter', () => highlight(k));
      target.addEventListener('pointerleave', () => highlight());
    }
    group.addEventListener('focus', () => highlight(k));
    group.addEventListener('blur', () => highlight());
    group.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelect(k);
      }
    });
    graph.append(group);
  }
  return labels.node;
}

export function createSignal({ db, youtube, getLocale, onExperiment, onTrending, sample, getKey, requireKey }) {
  const root = el('section', { className: 'stack page' }, el('h2', {}, '키워드 시그널'));
  const networkPage = el('section', { className: 'stack' },
    el('p', {}, '수집한 영상 제목을 분석합니다. 검색량이 아닙니다.'));
  const status = statusLine();
  const summary = el('p');
  const results = el('div', { className: 'stack' });
  const detail = el('section', { className: 'card stack', hidden: true, tabIndex: -1 });
  const source = select([['popular', '인기 전체'], ['category', '카테고리'],
    ['seed', '내 분야 씨앗'], ['experiment', '내 실험 결과']]);
  const category = select(categories.slice(1));
  const seed = el('input', { placeholder: '예: 요가', maxLength: 100 });
  const format = select([['all', '전체'], ['shorts', '쇼츠'], ['long', '롱폼']]);
  const period = select([['all', '전체'], ['7', '최근 7일'], ['30', '최근 30일']]);
  const sourceChips = el('div');
  let chosenRegion = getLocale().region;
  let region = sample.popular[chosenRegion] ? chosenRegion : 'KR';
  const categoryField = el('label', { className: 'field', hidden: true }, '카테고리', category);
  const seedField = el('label', { className: 'field', hidden: true }, '분야 키워드', seed,
    el('small', {}, '최근 30일 영상 검색 · 캐시가 없으면 검색 100단위'));
  const form = el('form', { className: 'card stack' }, el('div', { className: 'form-grid' },
    categoryField, seedField,
    el('label', { className: 'field' }, '영상 형식', format), el('label', { className: 'field' }, '게시 기간', period)),
  el('div', { className: 'actions' }, el('button', { type: 'submit', className: 'primary' }, '시그널 보기')));
  networkPage.append(sourceChips, form, status, summary, results, detail);
  let requestId = 0;
  let data;
  let sortKey = 'count';
  let ascending = false;

  function sourceNavigation() {
    const kind = source.value;
    sourceChips.replaceChildren(chips([...regions.map(([code]) => [code, '인기 ' + code]),
      ['category', '카테고리'], ['seed', '내 분야'], ['experiment', '내 실험']],
    kind === 'popular' ? region : kind, value => {
      source.value = sample.popular[value] ? 'popular' : value;
      if (source.value === 'popular') region = value;
      categoryField.hidden = source.value !== 'category';
      seedField.hidden = source.value !== 'seed';
      sourceNavigation();
      if (source.value === 'popular' || source.value === 'experiment') {
        load();
      } else {
        requestId++;
        detail.hidden = true;
        summary.replaceChildren();
        status.textContent = '';
        results.replaceChildren();
        if (source.value === 'seed') seed.focus();
        else category.focus();
      }
    }, '시그널 출처'));
  }

  function showKeyword(k) {
    const { signal, videos, changes, isSample, now } = data;
    const node = signal.nodes.find(node => node.k === k);
    const linked = signal.edges.filter(edge => edge.a === k || edge.b === k).sort((a, b) => b.w - a.w);
    const videoIds = new Set(node.videoIds);
    const matches = trendingItems(videos.filter(video => videoIds.has(video.id)), 'all', 'ratio', now);
    detail.hidden = false;
    detail.replaceChildren(el('h3', {}, k, ...sampleMark(isSample)), el('p', {},
      '영상 ' + number(node.count) + '개 · 최근 7일 ' + percent(node.recentRatio) + ' · ' + deltaLabel(changes[k])),
    button('이 키워드로 실험', () => onExperiment(k)),
    el('h4', {}, '자주 함께 나온 키워드'),
    linked.length ? el('div', { className: 'actions' }, ...linked.map(({ a, b, w }) => {
      const word = a === k ? b : a;
      return button(word + ' · ' + w + '회', () => showKeyword(word));
    })) : el('p', {}, '두 번 이상 함께 나온 키워드가 없습니다.'),
    el('h4', {}, '이 키워드가 포함된 영상'),
    videoGrid(matches, video => ({ now, detail: '구독자의 ' + ratio(video.ratio) })));
    detail.focus();
  }

  function render() {

    if (!data) return;
    const { signal, changes, key, isSample } = data;
    if (!signal.nodes.length) {
      results.replaceChildren(el('p', {}, '두 영상 이상에서 등장한 키워드가 없습니다.'));
      return;
    }
    const columns = [['k', '키워드'], ['count', '영상 수'], ['avgRatio', '평균 배수'], ['delta', '증감']];
    const maxCount = Math.max(...signal.nodes.map(node => node.count));
    const value = node => sortKey === 'delta' ? changes[node.k].delta : node[sortKey];
    const nodes = [...signal.nodes].sort((a, b) => {
      const left = value(a);
      const right = value(b);
      if (left === null || right === null) return Number(left === null) - Number(right === null);
      const order = sortKey === 'k' ? left.localeCompare(right, 'ko') : left - right;
      return ascending ? order : -order;
    });
    const header = el('tr', {}, ...columns.map(([field, label]) => {
      const heading = el('th', { scope: 'col' }, button(label, () => {
        ascending = sortKey === field ? !ascending : field === 'k';
        sortKey = field;
        render();
        results.querySelector('[aria-sort] button')?.focus();
      }));
      if (sortKey === field) heading.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
      return heading;
    }));
    const rows = nodes.map(node => el('tr', {},
      el('th', { scope: 'row' }, button(node.k, () => showKeyword(node.k))),
      el('td', {}, number(node.count), bar(node.count, maxCount, node.count + '개')),
      el('td', {}, ratio(node.avgRatio)), el('td', {}, deltaLabel(changes[node.k]))));
    results.replaceChildren(el('div', { className: 'split signal-split' },
      el('section', { className: 'card stack compact' }, el('h3', {}, '키워드 순위', ...sampleMark(isSample)),
        el('table', { className: 'signal-table' }, el('thead', {}, header), el('tbody', {}, ...rows))),
      el('section', { className: 'card stack graph-panel' }, el('h3', {}, '키워드 연결망', ...sampleMark(isSample)), drawGraph(signal, key, showKeyword),
        el('small', {}, '원 크기는 영상 수, 따뜻한 색은 높은 평균 배수, 굵은 선은 잦은 동시 출현을 뜻합니다.'))));
  }

  async function load(requestLive = false) {
    const id = ++requestId;
    const kind = source.value;
    const term = kind === 'seed' ? normalizeQuery(seed.value) : kind === 'category' ? category.value : '';
    const { language } = getLocale();
    const formatValue = format.value;
    const periodValue = period.value;
    if (kind === 'seed' && !term) { status.textContent = '분야 키워드를 입력하세요.'; return; }
    if (['seed', 'category'].includes(kind) && (!requestLive || !await requireKey())) return;
    if (id !== requestId) return;
    const isSample = !getKey();
    const now = isSample ? Date.parse(sample.collectedAt) : Date.now();
    const contextRegion = kind === 'popular' ? region : getLocale().region;
    const key = JSON.stringify([kind, term, contextRegion, kind === 'seed' || kind === 'experiment' ? language : '', formatValue, periodValue]);
    data = null;
    detail.hidden = true;
    results.replaceChildren(skeleton(3));
    summary.replaceChildren();
    status.textContent = '영상 제목을 불러오는 중…';
    try {
      let sourceVideos;
      if (kind === 'seed') {
        sourceVideos = await youtube.search(term, { max: 50, recentDays: 30 });
      } else if (kind === 'experiment') {
        sourceVideos = isSample ? Object.values(sample.searches).flat() : (await youtube.experimentSearches()).flatMap(entry => entry.videos);
        if (!sourceVideos.length) throw new Error('제목 실험실에서 검색한 결과가 아직 없습니다.');
      } else {
        sourceVideos = isSample ? sample.popular[region] : await youtube.mostPopular(term || undefined, { region: contextRegion });
      }
      if (id !== requestId) return;
      const deduped = [...new Map(sourceVideos.map(video => [video.id, video])).values()];
      const videos = trendingItems(deduped, formatValue, 'daily', now).filter(video => {
        const age = (now - Date.parse(video.publishedAt)) / dayMs;
        return periodValue === 'all' || (age >= 0 && age <= Number(periodValue));
      });
      const signal = buildSignal(videos, { now });
      const date = new Date(now + 9 * 3600000).toISOString().slice(0, 10);
      const observation = { date, source: key,
        counts: Object.fromEntries([...keywordVideos(videos)].map(([word, group]) => [word, group.length])) };
      let previous;
      if (!isSample) {
        await db.pruneSignals(now);
        const records = await db.all('signals');
        if (id !== requestId) return;
        previous = records.filter(item => item.source === key && item.date < date)
          .sort((a, b) => b.date.localeCompare(a.date))[0];
        if (!records.some(item => item.source === key && item.date === date)) {
          await db.saveSignal(JSON.stringify([key, date]), observation);
        }
      }
      if (id !== requestId) return;
      data = { signal, videos, key, changes: diffObservation(previous, observation), isSample, now };
      status.textContent = previous ? '이전 관측 ' + previous.date + '과 비교' : '첫 관측';
      summary.replaceChildren('수집한 영상 제목 기반 · 표본 ' + number(signal.sample) + '개');
      render();
    } catch (error) {
      if (id === requestId) {
        status.textContent = '';
        results.replaceChildren(errorBox(error));
      }
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    load(true);
  });
  root.append(el('div', { className: 'chips' }, button('시그널 보기', () => {
    source.value = 'popular';
    seedField.hidden = true;
    categoryField.hidden = true;
    sourceNavigation();
    load();
  }, { ariaPressed: 'true' }), button('요즘 뜨는 영상', onTrending)), networkPage);
  sourceNavigation();
  return { node: root, refresh() {
    const locale = getLocale().region;
    if (locale !== chosenRegion) {
      chosenRegion = locale;
      if (sample.popular[locale]) region = locale;
    }
    sourceNavigation();
    if (source.value === 'popular' || source.value === 'experiment') load();
  }, setSeed(value) {
    requestId++;
    source.value = 'seed';
    seed.value = value;
    seedField.hidden = false;
    categoryField.hidden = true;
    detail.hidden = true;
    status.textContent = '';
    summary.replaceChildren();
    results.replaceChildren();
    sourceNavigation();
    seed.focus();
  } };
}
