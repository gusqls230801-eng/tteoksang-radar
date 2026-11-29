import { exportData, importData } from '../core/backup.js';
import { actualRank, grade, hitRate, parseVideoId, primaryQuery, primaryResult, processDue, rankHit } from '../core/ledger.js';
import { koCount } from '../core/format.js';
import { estimateRank, estimateViews } from '../core/score.js';
import { button, download, el, estimateBadge, statusLine } from '../dom.js';
import { bar, donut } from '../ui/charts.js';
import { empty, sampleMark, sectionTitle } from '../ui/components.js';

function describeRate({ hit, total }) {
  return total ? Math.round(hit / total * 100) + '% (' + hit + ' / ' + total + '건)' : '채점 0건';
}

function checkLine(label, check) {
  if (!check) return el('li', {}, label + ' · 대기 중');
  if (check.missing) return el('li', {}, label + ' · 확인 불가');
  const observed = check.dayN ? ' · ' + check.dayN + '일차 값으로 ' + (label === '7일' ? '채점' : '기록') : '';
  const result = check.grade ? ' · ' + check.grade : label === '7일' ? ' · 비교할 예상 조회 구간 없음' : '';
  return el('li', {}, label + ' · ' + koCount(check.views) + '회' + result + observed);
}

function makeSamples(snapshot) {
  return Object.entries(snapshot.searches).flatMap(([q, videos]) => {
    const now = Date.parse(snapshot.collectedAt);
    const index = videos.findIndex(video => video.subs > 0 && now - Date.parse(video.publishedAt) >= 7 * 86400000);
    if (index < 0) return [];
    const video = videos[index];
    const results = videos.filter((_, i) => i !== index);
    const views = estimateViews({ results, subs: video.subs });
    const rank = estimateRank({ results, title: video.title, query: q, subs: video.subs });
    const dayN = Math.floor((now - Date.parse(video.publishedAt)) / 86400000);
    return [{ id: 'sample-' + video.id, chosenTitle: video.title, sample: true, demo: true, primaryQuery: q,
      createdAt: snapshot.collectedAt, results: { [q]: { rank, views } }, videoId: video.id,
      checks: { d7: { views: video.views, grade: grade(video.views, views), actualRank: index + 1, dayN } } }];
  });
}

export function createLedger({ db, youtube, getKey, reloadPreferences, sample, requireKey }) {
  const node = el('section', { className: 'stack page' }, sectionTitle('채점 장부'));
  const status = statusLine();
  const controls = el('fieldset', { className: 'stack' });
  const list = el('div', { className: 'stack' });
  const standaloneUrl = el('input', { required: true, inputMode: 'url', placeholder: '유튜브 주소 또는 영상 ID' });
  const target = el('select', { ariaLabel: '연결할 실험' });
  const addVideo = el('form', { className: 'card stack' }, el('h3', {}, '영상 주소 추가'),
    el('div', { className: 'form-grid' }, el('label', { className: 'field' }, '게시한 영상', standaloneUrl),
      el('label', { className: 'field' }, '연결할 실험', target)),
    el('button', { type: 'submit', className: 'primary' }, '영상 확인 및 추가'));
  node.append(status, controls);
  let focusId;
  const demo = makeSamples(sample);

  let tail = Promise.resolve();
  let checking;
  function serialize(work) {
    const pending = tail.then(work);
    tail = pending.catch(() => {});
    return pending;
  }

  function action(work, messageNode = status) {
    return async event => {
      event?.preventDefault();
      if (controls.disabled) return;
      controls.disabled = true;
      messageNode.textContent = '처리 중…';
      try {
        messageNode.textContent = await serialize(work) ?? '';
      } catch (error) {
        messageNode.textContent = error.message || '장부를 갱신하지 못했습니다.';
      } finally {
        controls.disabled = false;
      }
    };
  }

  function compareBars(rate, isSample) {
    return el('section', { className: 'metric-card stack compact' }, el('h3', {}, 'AI 제목 vs 원래 제목', ...sampleMark(isSample)),
      ...[['AI 제목', rate.byChoice.ai], ['원래 제목', rate.byChoice.orig]].map(([label, stats]) =>
        el('div', { className: 'stack compact' }, el('strong', {}, label),
          ...[['조회', stats.views], ['순위', stats.rank]].map(([kind, values]) =>
            el('div', {}, el('small', {}, kind + ' · ' + describeRate(values)),
              bar(values.hit, values.total, kind + ' ' + describeRate(values)))))));
  }

  async function render() {
    const experiments = (await db.all('experiments')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const isDemo = !getKey() && !experiments.length;
    const items = isDemo ? demo : experiments;
    const rate = hitRate(items.filter(exp => isDemo || !exp.sample));
    const totals = el('div', { className: 'ledger-summary' },
      ...[['조회 구간 적중률', rate.views], ['순위 구간 적중률', rate.rank]].map(([label, stats]) =>
        el('section', { className: 'metric-card stack compact' }, el('h3', {}, label, ...sampleMark(isDemo)),
          donut(stats.total ? stats.hit / stats.total : null, label), el('small', {}, describeRate(stats)))),
      compareBars(rate, isDemo));
    const oldTarget = target.value;
    target.replaceChildren(el('option', { value: '' }, '영상만 기록'), ...experiments.map(exp =>
      el('option', { value: exp.id }, exp.chosenTitle)));
    if (experiments.some(exp => exp.id === oldTarget)) target.value = oldTarget;
    const cards = items.map(card);
    list.replaceChildren(totals, ...(isDemo ? [el('small', {}, '샘플 영상의 수집 시점 조회수와 검색 위치로 채점 흐름을 재현했습니다.')] : []),
      ...cards);
    if (!items.length) list.append(empty('제목 실험실에서 실험을 저장하거나 영상 주소를 추가하세요.'));
    if (focusId) {
      const index = items.findIndex(exp => exp.id === focusId);
      if (index >= 0) cards[index].focus();
      focusId = undefined;
    }
  }

  async function updateDue() {
    if (!getKey()) return;
    const before = await db.all('experiments');
    const after = await processDue({ experiments: before, youtube });
    const changed = after.filter((exp, i) => exp !== before[i]);
    if (changed.length) await db.mergeBackup({ experiments: changed, settings: {} });
    return changed.length > 0;
  }

  function refresh() {
    if (checking) return checking;
    checking = serialize(async () => {
      await render();
      try {
        if (await updateDue()) await render();
        status.textContent = '';
      } catch (error) {
        status.textContent = error.message || '자동 채점에 실패했습니다.';
      }
    }).catch(error => { status.textContent = error.message; }).finally(() => { checking = null; });
    return checking;
  }

  function card(exp) {
    const d7 = exp.checks?.d7;
    const state = d7 ? d7.missing ? '확인 불가' : d7.grade || '7일 점검' :
      exp.checks?.d3 ? exp.checks.d3.missing ? '확인 불가' : '3일 점검' : '대기';
    const heading = el('div', { className: 'section-title' }, el('div', {}, el('h3', {}, exp.chosenTitle, ...sampleMark(exp.sample)),
      el('small', {}, new Date(exp.createdAt).toLocaleDateString('ko-KR'))),
      el('span', { className: 'badge' + (state === '적중' ? ' success' : '') }, state));
    const q = primaryQuery(exp);
    const prediction = primaryResult(exp);
    const observations = el('ul', {}, checkLine('3일', exp.checks?.d3), checkLine('7일', exp.checks?.d7));
    const item = el('article', { className: 'card stack', tabIndex: -1 }, heading);
    if (q) item.append(el('p', {}, '저장 검색어 · ' + q));
    if (prediction?.rank) item.append(el('p', {}, '예상 순위 ',
      prediction.rank.outside ? '상위 20위 밖 가능성 높음' : prediction.rank.low + '~' + prediction.rank.high + '위', estimateBadge()));
    if (Number.isFinite(prediction?.views?.low) && Number.isFinite(prediction.views.high)) {
      const { low, high } = prediction.views;
      const actual = d7?.views ?? exp.checks?.d3?.views;
      const max = Math.max(high, actual ?? 0, 1);
      item.append(el('div', { className: 'stack compact ledger-bars' },
        el('small', {}, '7일 예상 조회수 ' + koCount(low) + '~' + koCount(high) + '회', estimateBadge()),
        bar(high, max, '예상 조회 구간', low),
        ...(Number.isFinite(actual) ? [el('small', {}, '관측 조회수 ' + koCount(actual) + '회'),
          bar(actual, max, '관측 조회수', 0, 'chart-success')] : [])));
    }
    const url = el('input', { type: 'text', inputMode: 'url', value: exp.videoUrl ?? '', required: true, placeholder: '유튜브 주소 또는 영상 ID' });
    const form = el('form', { className: 'actions' }, el('label', { className: 'field' }, '게시한 영상', url),
      el('button', { type: 'submit' }, '영상 확인 및 연결'));
    form.addEventListener('submit', action(() => linkVideo(url.value, exp.id)));
    if (!exp.demo) item.append(form);
    item.append(observations);
    if (d7 && !d7.missing && q && exp.videoId) {
      if (Object.hasOwn(d7, 'actualRank')) {
        const label = d7.actualRank === null ? '50위 밖' : d7.actualRank + '위';
        item.append(el('p', {}, '실제 검색 순위 ' + label +
          (prediction?.rank ? ' · ' + (rankHit(prediction.rank, d7.actualRank) ? '예상 구간 적중' : '예상 구간 밖') : '')));
      } else if (!exp.demo) {
        item.append(button('실제 검색 순위 확인 (100단위)', action(async () => {
          if (!await requireKey()) return;
          const latest = await db.get('experiments', exp.id);
          const result = await actualRank({ exp: latest, youtube });
          await db.put('experiments', exp.id, { ...latest, checks: { ...latest.checks,
            d7: { ...latest.checks.d7, actualRank: result, rankAt: new Date().toISOString() } } });
          await render();
          return '실제 검색 순위를 확인했습니다.';
        })));
      }
    }
    return item;
  }

  async function linkVideo(url, experimentId) {
    const id = parseVideoId(url);
    if (!id) throw new Error('유튜브 영상 주소 또는 11자리 영상 ID를 입력하세요.');
    if (!await requireKey()) return;
    const [video] = await youtube.videos([id]);
    if (!video || !Number.isFinite(Date.parse(video.publishedAt))) throw new Error('영상 확인 불가. 공개 상태와 주소를 확인하세요.');
    const latest = experimentId ? await db.get('experiments', experimentId) : null;
    if (experimentId && !latest) throw new Error('연결할 실험을 찾을 수 없습니다.');
    const entry = latest ?? { id: crypto.randomUUID(), createdAt: new Date().toISOString(),
      chosenTitle: video.title, titles: [video.title], subs: 0, format: video.durationSec <= 60 ? 'shorts' : 'long',
      queries: [], results: {}, aiTitles: [], checks: {} };
    const linked = { ...entry, videoUrl: url.trim(), videoId: id, publishedAt: video.publishedAt,
      checks: entry.videoId === id ? entry.checks : {} };
    const [updated] = await processDue({ experiments: [linked], youtube: { videos: async () => [video] } });
    await db.put('experiments', entry.id, updated);
    focusId = entry.id;
    await render();
    return '영상 연결 완료 · 게시일 ' + new Date(video.publishedAt).toLocaleDateString('ko-KR') + ' · 현재 ' + koCount(video.views) + '회';
  }

  addVideo.addEventListener('submit', action(async () => {
    const message = await linkVideo(standaloneUrl.value, target.value);
    if (message) standaloneUrl.value = '';
    return message;
  }));

  const importFile = el('input', { type: 'file', accept: '.json,application/json' });
  const backupStatus = statusLine();
  const backup = el('section', { className: 'card stack' }, el('h3', {}, '백업'), backupStatus,
    el('div', { className: 'actions' }, button('JSON 내보내기', action(async () => {
    await Promise.all([db.pruneSignals(), db.pruneChannelObservations()]);
    const [experiments, settings, channels, channelFolders, channelObs, signals] = await Promise.all([
      db.all('experiments'), db.get('settings', 'preferences'), db.all('channels'), db.all('channelFolders'),
      db.all('channelObs'), db.all('signals')
    ]);
    const text = exportData({ experiments, settings: settings ?? {}, channels, channelFolders, channelObs, signals });
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    download('떡상-레이더-백업.json', url);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return '백업 파일을 내보냈습니다.';
  }, backupStatus)), el('label', { className: 'field' }, 'JSON 가져오기 파일', importFile),
  button('가져오기', action(async () => {
    if (!importFile.files[0]) throw new Error('가져올 JSON 파일을 선택하세요.');
    const data = importData(await importFile.files[0].text());
    await db.mergeBackup(data);
    await Promise.all([db.pruneSignals(), db.pruneChannelObservations()]);
    await reloadPreferences();
    importFile.value = '';
    await render();
    return '실험 ' + data.experiments.length + '건과 관심 채널 ' + (data.channels?.length ?? 0) +
      '개를 가져왔습니다. 같은 기록은 가져온 내용으로 갱신했습니다.';
  }, backupStatus))));
  controls.append(addVideo, list);
  return { node, refresh, backup, setVideo(value) {
    standaloneUrl.value = value;
    standaloneUrl.focus();
  }, selectExperiment(id) { focusId = id; } };
}
