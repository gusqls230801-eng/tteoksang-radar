import { findQueries, runExperiment } from '../core/experiment.js';
import { koCount } from '../core/format.js';
import { estimateRank } from '../core/score.js';
import { suggestTitles } from '../core/aiTitles.js';
import { containsQuery, normalizeQuery, titleMetrics } from '../core/text.js';
import { button, download, el, estimateBadge, number, percent, statusLine } from '../dom.js';
import { previewRows, renderPreview } from '../preview.js';
import { drawThumbnail } from '../thumb.js';
import { bar, donut, rankGauge } from '../ui/charts.js';
import { chips, kpi, sampleMark, skeleton, videoGrid, why } from '../ui/components.js';

export const aiNotice = "측정상 노출이 유리한 제목이지 클릭·조회 보장이 아닙니다. 유튜브 스튜디오의 '테스트 및 비교'(계정에 따라 제목 테스트 가능)로 실제 검증해 보세요.";
const rankLabel = rank => rank.outside ? '상위 20위 밖 가능성 높음' : rank.low + '~' + rank.high + '위';

function label(title, input) {
  return el('label', { className: 'field' }, title, input);
}

function selectedButton(title, selected, click) {
  const node = button(title, click);
  node.setAttribute('aria-pressed', String(selected));
  return node;
}

function showBasis(rank, views) {
  const details = el('details', {}, el('summary', {}, '왜 이 숫자?'),
    el('p', {}, '비슷한 규모 채널의 위치와 제목의 검색어 포함 여부로 순위 구간을 계산합니다.'),
    el('p', {}, '조회 구간은 기준 영상의 조회수 ÷ 구독자 수 배수 중 25∼75% 구간에 내 구독자 수를 곱합니다.'));
  if (rank.basis.length) {
    details.append(el('h4', {}, '순위 기준 영상'), el('ul', {},
      ...rank.basis.map(video => el('li', {}, video.rank + '위 · ' + video.title))));
  }
  if (views.basis.length) {
    details.append(el('h4', {}, '조회 구간 기준 영상'), el('ul', {},
      ...views.basis.map(video => el('li', {}, video.title + ' · ' + number(video.views) + '회 / ' + number(video.subs) + '명'))));
  }
  return details;
}

const example = '자취 3년차가 알려주는 10분 자취 요리 꿀팁';

export function createLab({ db, youtube, suggest, gemini, hasGemini, onSaved, sample, getKey, requireKey, quota }) {
  const root = el('section', { className: 'stack page' }, el('h2', {}, '제목 실험실'));
  const controls = el('fieldset', { className: 'stack' });
  const status = statusLine();
  const titlesPanel = el('div', { className: 'stack compact' });
  const titleInputs = [];
  const firstTitle = addTitle();
  const add = button('+ 제목 안 추가', () => addTitle().focus(), { className: 'quiet' });
  const subs = el('input', { type: 'number', min: '0', step: '1', inputMode: 'numeric' });
  const channel = el('input', { type: 'text', placeholder: '채널 주소 또는 @핸들' });
  const format = el('select', {}, el('option', { value: 'shorts' }, '쇼츠'), el('option', { value: 'long' }, '롱폼'));
  const photo = el('input', { type: 'file', accept: 'image/*' });
  const overlay = el('input', { type: 'text', maxLength: 42, placeholder: '썸네일에 넣을 문구' });
  const manual = el('input', { type: 'search', placeholder: '직접 추가할 검색어', maxLength: 150 });
  manual.setAttribute('aria-label', '직접 추가할 검색어');
  const queryHeading = el('h3', {}, '예상 검색어');
  const queryList = el('div', { className: 'query-chips' });
  const cost = el('small', {});
  const formatChips = el('div');
  const runQuery = button('분석하기', () => startMeasurement(), { className: 'primary' });
  const output = el('div', { className: 'stack' });
  const inputPanel = el('section', { className: 'card stack' });
  const queryPanel = el('section', { className: 'card stack' });
  root.append(status, controls);
  controls.append(inputPanel, queryPanel, output);

  let options = [];
  let checked = new Set();
  let channelTitle = '';
  let evaluation;
  let selectedTitle;
  let active;
  let draft;
  let ai;
  let thumb = '';
  let mode = 'mobile';
  let initialized = false;
  let titleRevision = 0;

  function addTitle(value = '') {
    const field = el('input', { value, maxLength: 250, placeholder: '영상 제목 입력', ariaLabel: '제목 안 ' + (titleInputs.length + 1) });
    titleInputs.push(field);
    const row = el('div', { className: 'title-input' }, field);
    if (titleInputs.length > 1) row.append(button('삭제', () => {
      titleInputs.splice(titleInputs.indexOf(field), 1);
      row.remove();
      titleInputs.forEach((input, index) => { input.ariaLabel = '제목 안 ' + (index + 1); });
      add.disabled = false;
      titleChanged();
      firstTitle.focus();
    }, { className: 'quiet', ariaLabel: '제목 안 삭제' }));
    titlesPanel.append(row);
    field.addEventListener('input', titleChanged);
    if (titleInputs.length === 5) add.disabled = true;
    return field;
  }

  function titleChanged() {
    titleRevision++;
    resetResult();
    renderQueries();
  }

  function renderCost() {
    const actual = checked.size && checked.size !== 3 ? ' · 선택 검색 ' + checked.size * 100 + '단위(보강 별도)' : '';
    cost.textContent = '약 310단위(검색어 3개) · 오늘 남은 실험 약 ' + quota.remainingExperiments() + '회' + actual;
  }

  function renderFormats() {
    formatChips.replaceChildren(chips([['long', '롱폼'], ['shorts', '쇼츠']], format.value, value => {
      format.value = value;
      resetResult();
      renderFormats();
    }, '영상 형식'));
  }

  function titles() {
    const values = [...new Set(titleInputs.map(field => field.value.trim()).filter(Boolean))];
    if (values.length < 1 || values.length > 5) throw new Error('제목을 1~5개 입력하세요.');
    return values;
  }

  function input() {
    const count = subs.valueAsNumber;
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('구독자 수를 0 이상의 정수로 입력하세요.');
    return { titles: titles(), subs: count, format: format.value };
  }

  function task(work, message = '처리 중…') {
    return async () => {
      if (controls.disabled) return;
      controls.disabled = true;
      status.textContent = message;
      try {
        await work();
        if (status.textContent === message) status.textContent = '';
      } catch (error) {
        status.textContent = error.message || '작업을 완료하지 못했습니다.';
      } finally {
        controls.disabled = false;
        renderCost();
      }
    };
  }

  function renderQueries() {
    const currentTitles = titleInputs.map(field => field.value.trim()).filter(Boolean);
    queryHeading.replaceChildren('예상 검색어', ...sampleMark(options.some(option => option.source === 'sample')));
    queryList.replaceChildren(...options.map(option => {
      const checkbox = el('input', { type: 'checkbox', checked: checked.has(option.q) });
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) checked.add(option.q);
        else checked.delete(option.q);
        renderCost();
      });
      const hits = currentTitles.map((title, i) => containsQuery(title, option.q) ? i + 1 : null).filter(Boolean);
      return el('label', { className: 'query-chip' }, checkbox, el('strong', {}, option.q),
        ...(option.source === 'sample' ? [] : [option.source === 'ai' || option.source === 'manual'
          ? el('span', { className: 'badge' }, option.source === 'ai' ? 'AI' : '직접')
          : el('span', { className: 'badge', title: '자동완성 순번' }, String(option.suggestRank))]),
        ...(hits.length ? [el('span', { className: 'hit-check', title: '포함된 제목 ' + hits.join(', ') + '번' }, '✓')] : []));
    }));
    renderCost();
  }

  function addQuery(value) {
    const q = normalizeQuery(value);
    if (!q) throw new Error('추가할 검색어를 입력하세요.');
    if (!options.some(option => option.q === q)) options.push({ q, suggestRank: null, source: 'manual' });
    checked.add(q);
    renderQueries();
    return q;
  }

  function resetResult() {
    evaluation = null;
    ai = null;
    output.replaceChildren();
  }

  async function measure(preferred, preferredQuery, isSample = false) {
    const values = input();
    const queries = options.filter(query => checked.has(query.q));
    if (!queries.length) throw new Error('측정할 검색어를 하나 이상 선택하세요.');
    const allTitles = preferred && !values.titles.includes(preferred) ? [...values.titles, preferred] : values.titles;
    const snapshot = isSample ? Date.parse(sample.collectedAt) : Date.now();
    const source = isSample ? { search: async q => sample.searches[q] ?? [] } : youtube;
    output.replaceChildren(skeleton(3));
    let result;
    try {
      result = await runExperiment({ ...values, titles: allTitles, queries, youtube: source, now: snapshot });
    } catch (error) {
      renderResults();
      if (!evaluation) output.replaceChildren();
      throw error;
    }
    draft = { ...values, queries, suggestions: [...options], ...result, isSample, snapshot };
    evaluation = result;
    selectedTitle = preferred ?? values.titles[0];
    active = preferredQuery ?? queries[0].q;
    ai = null;
    renderResults();
  }

  function selectedRank(data, q, title) {
    if (Object.hasOwn(data.ranks, title)) return data.ranks[title];
    return estimateRank({ results: data.results, title, query: q, subs: draft.subs });
  }

  function updatePreviewTitle(title) {
    selectedTitle = title;
    renderResults();
  }

  function renderResults() {
    if (!evaluation) return;
    const data = evaluation.perQuery[active];
    const rank = selectedRank(data, active, selectedTitle);
    const { views, competition } = data;
    const availableTitles = [...new Set([...draft.titles, ...Object.keys(data.ranks),
      ...(ai?.recommended.map(item => item.title) ?? [])])];
    const title = el('select', {}, ...availableTitles.map(value => el('option', { value }, value)));
    title.value = selectedTitle;
    title.addEventListener('change', () => updatePreviewTitle(title.value));
    const tabs = el('div', { className: 'actions' }, ...draft.queries.map(({ q }) => selectedButton(q, q === active, () => {
      active = q;
      renderResults();
    })));
    const layouts = el('div', { className: 'actions' }, ...[['mobile', '모바일'], ['pc', 'PC']].map(([value, label]) =>
      selectedButton(label, value === mode, () => { mode = value; renderResults(); })));
    const viewText = views.low === null ? '산출 근거 없음' : koCount(views.low) + '~' + koCount(views.high) + '회';
    const evidence = [...new Map([...rank.basis, ...views.basis].map(video => [video.id, video])).values()].slice(0, 3);
    const stats = el('div', { className: 'stack' },
      el('article', { className: 'metric-card stack compact' },
        el('h4', {}, '예상 순위', estimateBadge(), ...sampleMark(draft.isSample)), el('strong', { className: 'metric-value' }, rankLabel(rank)),
        rankGauge(rank), el('span', { className: 'badge level-' + rank.firstPage }, '첫 화면 가능성 ' + rank.firstPage),
        why('상위 20개 결과에서 비슷한 규모 채널의 순위와 제목의 검색어 포함 여부를 기준으로 계산합니다.')),
      el('article', { className: 'metric-card stack compact' },
        el('h4', {}, '7일 예상 조회 구간', estimateBadge(), ...sampleMark(draft.isSample)), el('strong', { className: 'metric-value' }, viewText),
        bar(views.high, (views.high || 1) * 1.25, '예상 조회 구간 ' + viewText, views.low),
        ...(views.thin ? [el('small', {}, '비슷한 규모의 영상 표본이 적습니다.')] : []),
        why('기준 영상의 구독자 대비 조회 배수 25~75% 구간을 내 채널 구독자 수에 적용합니다.')),
      el('article', { className: 'metric-card stack compact' },
        el('h4', {}, '경쟁 미터', estimateBadge(), ...sampleMark(draft.isSample)), el('span', { className: 'badge pressure-' + competition.level }, '경쟁 ' + competition.level),
        el('div', { className: 'donut-row' }, donut(competition.bigRatio, '대형 채널 비율'),
          el('div', {}, el('small', {}, '대형 채널 비율'),
            el('strong', {}, '상위 조회 중앙값 ' + koCount(competition.median) + '회'))),
        why('공개 구독자 10만 이상 채널 비율과 상위 영상의 조회수 중앙값으로 경쟁도를 계산합니다.')),
      el('article', { className: 'metric-card stack compact' }, el('h4', {}, '근거 영상', ...sampleMark(draft.isSample)),
        videoGrid(evidence, { now: draft.snapshot }, 3), showBasis(rank, views)));
    const preview = renderPreview(previewRows(data.results, selectedTitle, thumb, rank, channelTitle || '내 채널',
      { now: draft.snapshot }), mode);
    if (mode === 'mobile') {
      const own = preview.querySelector('.own');
      layouts.append(button('내 영상 위치로', () => {
        preview.scrollTop = Math.max(0, own.offsetTop - preview.clientHeight * .35);
      }, { className: 'quiet preview-jump' }));
    }
    const panel = el('section', { className: 'card stack' }, el('h3', {}, '검색 미리 보기', ...sampleMark(draft.isSample)), tabs,
      label('미리 볼 제목', title), el('small', {}, '유튜브 검색 결과는 시청자마다 다를 수 있습니다.'),
      el('div', { className: 'lab-results' }, el('div', { className: 'stack preview-column' }, layouts, preview), stats));
    const aiPanel = el('section', { className: 'card stack' }, el('h3', {}, 'AI 제목 제안'), el('p', {}, aiNotice));
    if (hasGemini() && !draft.isSample) {
      aiPanel.append(button('AI 제목 측정', task(async () => {
        const chosenTitle = draft.titles.includes(selectedTitle) ? selectedTitle : draft.titles[0];
        if (!draft.titles.includes(selectedTitle)) selectedTitle = chosenTitle;
        ai = await suggestTitles({ exp: { ...draft, chosenTitle }, gemini, suggest });
        renderResults();
      }, 'AI 제목을 만들고 측정하는 중…')));
    } else {
      aiPanel.append(el('p', {}, '실시간 검색 결과와 Gemini 키를 연결하면 제목 제안을 사용할 수 있습니다.'));
    }
    if (ai?.none) aiPanel.append(el('p', {}, '더 나은 후보를 찾지 못함'));
    for (const item of ai?.recommended ?? []) {
      aiPanel.append(el('article', { className: 'item' }, el('strong', {}, item.title),
        el('div', { className: 'chips' }, ...item.reasons.map(reason =>
          el('span', { className: 'badge success' }, ...reason.split(/(\(추정\))/).map(part => part === '(추정)' ? estimateBadge() : part)))),
        el('div', { className: 'actions' }, button('미리 보기에 넣기', () => updatePreviewTitle(item.title)),
          button('복사', task(async () => { await navigator.clipboard.writeText(item.title); status.textContent = '제목을 복사했습니다.'; })))));
    }
    if (ai?.newQuery.length) {
      const more = el('details', {}, el('summary', {}, '새 검색어를 노리는 제목(순위 미측정)'));
      aiPanel.append(more);
      for (const item of ai.newQuery) {
        more.append(el('article', { className: 'item' }, el('strong', {}, item.title),
          button('“' + item.q + '” 추가 및 측정 (검색 100단위)', task(async () => {
            if (!await requireKey()) return;
            addQuery(item.q);
            await measure(item.title, item.q);
          }))));
      }
    }
    const save = button('선택한 제목으로 장부에 저장', task(async () => {
      const results = Object.fromEntries(draft.queries.map(({ q }) => {
        const data = evaluation.perQuery[q];
        return [q, { rank: selectedRank(data, q, selectedTitle), views: data.views, competition: data.competition }];
      }));
      const id = crypto.randomUUID();
      await db.put('experiments', id, { id, createdAt: new Date().toISOString(), titles: draft.titles,
        chosenTitle: selectedTitle, subs: draft.subs, format: draft.format,
        queries: draft.queries.map(query => query.source === 'sample' ? { ...query, source: 'manual' } : query), results,
        primaryQuery: active, ...(draft.isSample ? { sample: true } : {}), aiTitles: ai?.recommended ?? [],
        titleChoice: ai?.recommended.some(item => item.title === selectedTitle) ? 'ai' : draft.titles.includes(selectedTitle) ? 'orig' : 'ai',
        videoUrl: null, videoId: null, publishedAt: null, checks: {}, ...(thumb ? { thumb } : {}) });
      status.textContent = '채점 장부에 저장했습니다.';
      onSaved?.();
    }), { className: 'primary' });
    output.replaceChildren(...(draft.titles.length > 1 ? [compareTitleTable()] : []), panel, aiPanel, save);
  }

  function compareTitleTable() {
    const titles = draft.titles;
    const queries = draft.queries;
    const hits = title => draft.suggestions.filter(({ q, source }) => source === 'suggest' && containsQuery(title, q)).length;
    const bestHits = Math.max(...titles.map(hits));
    const bestRanks = queries.map(({ q }) => Math.min(...titles.map(title => evaluation.perQuery[q].ranks[title].mid)));
    const table = el('table', { className: 'signal-table title-table' },
      el('thead', {}, el('tr', {}, ...['제목', ...queries.map(({ q }) => q), '자동완성 포함', '길이']
        .map(label => el('th', { scope: 'col' }, label)))), el('tbody', {}, ...titles.map(title => {
        const ranks = queries.map(({ q }, index) => {
          const rank = evaluation.perQuery[q].ranks[title];
          return el('td', { className: !rank.outside && rank.mid === bestRanks[index] ? 'best-cell' : '' },
            el('small', { className: 'mobile-cell-label' }, q), rankLabel(rank), estimateBadge());
        });
        return el('tr', {}, el('th', { scope: 'row' }, title), ...ranks,
          el('td', { className: bestHits > 0 && hits(title) === bestHits ? 'best-cell' : '' },
            el('small', { className: 'mobile-cell-label' }, '자동완성 포함'), hits(title) + '개'),
          el('td', {}, el('small', { className: 'mobile-cell-label' }, '길이'), titleMetrics(title).len + '자'));
      })));
    return el('section', { className: 'card stack' }, el('h3', {}, '제목 비교', ...sampleMark(draft.isSample)), table);
  }

  const png = button('내 시안 PNG 저장', () => download('내-썸네일.png', thumb), { disabled: true });
  inputPanel.append(el('label', { className: 'field', htmlFor: 'first-title' }, '영상 제목'), titlesPanel, add,
    el('div', { className: 'form-grid' }, label('내 채널 구독자 수', subs), el('div', { className: 'field' }, '영상 형식', formatChips)),
    el('div', { className: 'actions' }, label('채널에서 구독자 수 가져오기', channel), button('채널 조회', task(async () => {
      const ref = channel.value.trim();
      if (!ref) throw new Error('채널 주소 또는 @핸들을 입력하세요.');
      if (!await requireKey()) return;
      const videoChannel = await youtube.channel(ref);
      channelTitle = videoChannel.title;
      if (videoChannel.subs === null) throw new Error('구독자 수가 비공개입니다. 직접 입력하세요.');
      subs.value = String(videoChannel.subs);
      resetResult();
      status.textContent = videoChannel.title + ' 구독자 수를 가져왔습니다.';
    }))),
    el('details', {}, el('summary', {}, '내 썸네일 시안 (선택)'), label('내 이미지', photo), label('시안 문구', overlay),
      el('div', { className: 'actions' }, button('시안 적용', task(async () => {
        thumb = photo.files[0] ? await drawThumbnail(photo.files[0], overlay.value) : '';
        png.disabled = !thumb;
        renderResults();
      })), png)), el('div', { className: 'actions' }, runQuery, cost));

  firstTitle.id = 'first-title';
  format.value = 'long';
  renderFormats();
  renderCost();

  async function autocomplete() {
    const found = await findQueries({ titles: titles(), suggest, gemini: getKey() && hasGemini() ? gemini : null });
    const own = options.filter(item => item.source === 'manual' && !found.some(query => query.q === item.q));
    options = [...found, ...own];
    checked = new Set([...found.slice(0, 3), ...own].map(item => item.q));
    resetResult();
    renderQueries();
    if (found.needManual && !own.length) status.textContent = '자동완성에서 검색어를 찾지 못했습니다. 사용할 검색어를 직접 입력하세요.';
  }

  const startMeasurement = task(async () => {
    input();
    if (!await requireKey()) return;
    if (!checked.size) {
      await autocomplete();
      if (!checked.size) return;
    }
    await measure();
  }, '검색 결과를 측정하는 중…');

  queryPanel.append(queryHeading, button('예상 검색어 찾기', task(autocomplete, '예상 검색어를 찾는 중…')), queryList,
    el('div', { className: 'actions' }, manual, button('직접 추가', task(() => {
      addQuery(manual.value);
      manual.value = '';
    }))),
    button('선택한 검색어 측정', task(async () => {
      input();
      if (!checked.size) throw new Error('측정할 검색어를 하나 이상 선택하세요.');
      if (await requireKey()) await measure();
    }, '검색 결과를 측정하는 중…'), { className: 'primary' }));

  subs.addEventListener('input', resetResult);
  for (const field of [firstTitle, subs]) field.addEventListener('keydown', event => {
    if (event.key === 'Enter') startMeasurement();
  });
  manual.addEventListener('keydown', event => {
    if (event.key === 'Enter') task(() => { addQuery(manual.value); manual.value = ''; })();
  });

  async function refresh() {
    if (initialized || getKey()) { renderResults(); return; }
    initialized = true;
    if (!firstTitle.value) firstTitle.value = example;
    if (!subs.value) subs.value = '10000';
    if (firstTitle.value !== example || options.length) return;
    const q = '자취 요리';
    options = [{ q, suggestRank: null, source: 'sample' }];
    checked = new Set([q]);
    renderQueries();
    const revision = titleRevision;
    await measure(undefined, undefined, true);
    if (revision !== titleRevision || getKey()) return;
    const found = await findQueries({ titles: [example], suggest });
    if (revision !== titleRevision || getKey() || draft?.isSample !== true) return;
    const sampleQuery = found.find(item => item.q === q) ?? { q, suggestRank: null, source: 'sample' };
    const manualOptions = options.filter(option => option.source === 'manual');
    options = [...found.filter(item => item.q !== q && !manualOptions.some(option => option.q === item.q)).slice(0, 4),
      sampleQuery, ...manualOptions];
    draft.suggestions = [...options];
    renderQueries();
  }

  return { node: root, refresh: () => refresh().catch(error => { status.textContent = error.message; }), setQuery(query) {
    addQuery(query);
    manual.value = query;
    manual.focus();
  }, setTitle(title) {
    for (const field of titleInputs.slice(1)) field.closest('.title-input').remove();
    titleInputs.splice(1);
    add.disabled = false;
    firstTitle.value = title;
    options = [];
    checked.clear();
    titleChanged();
    firstTitle.focus();
  } };
}
