import { analyzeChannel, compareChannels, obsDelta } from '../core/channel.js';
import { button, el, number, percent, statusLine } from '../dom.js';
import { trendingItems } from './trending.js';
import { koCount, multiple } from '../core/format.js';
import { heatmap } from '../ui/charts.js';
import { avatar, errorBox, kpi, sampleMark, skeleton, videoGrid } from '../ui/components.js';

const count = (value, unit = '') => Number.isFinite(value) ? number(Math.round(value * 10) / 10) + unit : '—';
const signed = (value, unit) => (value > 0 ? '+' : '') + count(value, unit);
const share = value => value === null ? '—' : percent(value);
const comparisonMetrics = [
  ['주당 업로드', row => count(row.perWeek, '개')],
  ['조회 중앙값', row => count(row.medianViews, '회')],
  ['배수 중앙값', row => multiple(row.medianRatio)],
  ['쇼츠 / 롱폼', row => row.sample ? share(row.shortsRatio) + ' / ' + share(1 - row.shortsRatio) : '—'],
  ['쇼츠 조회 중앙값', row => count(row.shortsMedian, '회')],
  ['롱폼 조회 중앙값', row => count(row.longMedian, '회')],
  ['히트 영상', row => count(row.hitCount, '개')],
  ['분석 표본', row => count(row.sample, '개')]
];

function deltaText(value, unit) {
  if (value === null) return '비교할 관측값 없음';
  return signed(value.delta, unit) + (value.perDay === null ? ' · 관측 간격 24시간 미만' :
    ' · 일평균 ' + signed(value.perDay, unit));
}

export function createChannelPage({ db, youtube, sample, getKey, requireKey, onExperiment, onKeyword }) {
  const root = el('section', { className: 'stack page' }, el('h2', {}, '채널 분석'));
  const status = statusLine();
  const results = el('div', { className: 'stack' });
  const submit = el('button', { type: 'submit', className: 'primary' }, '채널 분석');
  const fields = ['내 채널', '비교 채널 1', '비교 채널 2'].map(label => ({
    label, input: el('input', { type: 'text', placeholder: '주소, @핸들 또는 채널 ID', maxLength: 250 })
  }));
  const form = el('form', { className: 'card stack' }, el('div', { className: 'form-grid' },
    ...fields.map(({ label, input }) => el('label', { className: 'field' }, label, input))), submit);
  root.append(el('small', {}, '최근 업로드 50개 표본이며 전체 이력이 아닙니다. 쇼츠는 영상 길이 60초 이하로 분류합니다.'), form, status, results);
  const sampleNow = Date.parse(sample.collectedAt);
  const example = { channel: sample.channel.channel, ...analyzeChannel({ ...sample.channel, now: sampleNow }), isSample: true };
  let analyses = [];

  async function fetchAnalysis(ref) {
    const { channel, videos } = await youtube.channelUploads(ref);
    return { channel, ...analyzeChannel({ channel, videos, now: Date.now() }) };
  }

  async function toggleInterest(channel, following) {
    try {
      if (following) await db.del('channels', channel.id);
      else await db.addFollowedChannel(channel);
      await render();
    } catch (error) {
      status.textContent = error.message;
    }
  }

  function channelCard(analysis, following, observations) {
    const { channel, perWeek, medianViews, medianRatio, isSample } = analysis;
    const delta = obsDelta(observations);
    const smallRatio = Number.isFinite(medianRatio) && medianRatio < 0.1;
    return el('article', { className: 'card stack' },
      el('div', { className: 'section-title' }, el('div', { className: 'actions' },
        avatar({ id: channel.id, title: channel.title, image: channel.thumb, large: true }),
        el('h3', {}, channel.title || channel.id, ...sampleMark(isSample))),
      button(following ? '관심 채널 해제' : '관심 채널에 추가', async event => {
        const control = event.currentTarget;
        control.disabled = true;
        try {
          if (isSample && !following) {
            if (!await requireKey()) return;
            const live = await fetchAnalysis(channel.id);
            await db.addFollowedChannel(live.channel);
            analyses = [live];
            await render();
          } else await toggleInterest(channel, following);
        } catch (error) { status.textContent = error.message; }
        finally { control.disabled = false; }
      })),
      el('div', { className: 'kpi-grid' },
        kpi('구독자', channel.subs === null ? '비공개' : koCount(channel.subs) + '명'),
        kpi('총 조회', koCount(channel.views) + '회'),
        kpi('공개 영상', koCount(channel.videoCount) + '개')),
      el('div', { className: 'chips' }, ...(observations.length < 2 ?
        [el('span', { className: 'badge' }, observations.length ? '첫 관측' : '관측 기록 없음')] : [
          el('span', { className: 'badge' }, '구독자 증감 ' + deltaText(delta.subs, '명')),
          el('span', { className: 'badge' }, '총 조회 증감 ' + deltaText(delta.views, '회'))
        ])),
      el('div', { className: 'kpi-grid' },
        kpi('주당 업로드', count(perWeek, '개')),
        kpi('영상당 조회 중앙값', medianViews === null ? '—' : koCount(medianViews) + '회'),
        kpi('배수 중앙값', smallRatio ? '해당 없음' : multiple(medianRatio),
          ...(smallRatio ? [el('small', {}, '구독자가 많아 배수가 작게 나옵니다')] : [])),
        kpi('쇼츠 비율', share(analysis.shortsRatio)),
        kpi('히트 수', analysis.hits.length + '개'),
        kpi('평균 제목 길이', count(analysis.titlePattern.avgLen, '자'))));
  }

  function videoList(videos, heading, order, { isSample, medianViews }) {
    const now = isSample ? sampleNow : Date.now();
    return el('section', { className: 'stack compact' }, el('h4', {}, heading, ...sampleMark(isSample)),
      videoGrid(trendingItems(videos, 'all', order, now), video => ({
        now, badge: order === 'views' && medianViews > 0 ? multiple(video.views / medianViews) : undefined,
        detail: '일평균 ' + koCount(video.daily) + ' · 구독자의 ' + multiple(video.ratio),
        action: { label: '이 제목 구조로 실험', run: () => onExperiment(video.title) }
      })));
  }

  function channelDetails(analysis) {
    const { titlePattern, uploadHeatmap, isSample } = analysis;
    return el('article', { className: 'card stack' },
      videoList(analysis.hits, '히트 영상', 'views', analysis),
      el('small', {}, '배지는 채널 조회 중앙값 대비 배수입니다.'),
      el('details', {}, el('summary', {}, '일평균 조회 상위 5개'), videoList(analysis.topPerDay, '일평균 조회', 'daily', analysis)),
      el('h4', {}, '업로드 히트맵 · 한국 시간', ...sampleMark(isSample)), heatmap(uploadHeatmap),
      el('h4', {}, '자주 쓰는 키워드', ...sampleMark(isSample)), keywordButtons(titlePattern.topKeywords),
      el('small', {}, '숫자 포함 ' + share(titlePattern.numberRatio) + ' · 질문형 ' + share(titlePattern.questionRatio)));
  }

  function keywordButtons(words) {
    return words.length ? el('div', { className: 'actions' }, ...words.map(word => button(word, () => onKeyword(word)))) :
      el('p', {}, '표시할 키워드가 없습니다.');
  }

  function comparison() {
    const { rows, sharedHitKeywords } = compareChannels(analyses);
    if (rows.length < 2) return [];
    const table = el('table', { className: 'signal-table channel-comparison' },
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, '비교 지표'),
        ...rows.map(row => el('th', { scope: 'col' }, row.channel.title || row.channel.id)))),
      el('tbody', {}, ...comparisonMetrics.map(([label, show]) => el('tr', {}, el('th', { scope: 'row' }, label),
        ...rows.map(row => el('td', {}, show(row)))))));
    const cards = el('div', { className: 'stack compact channel-comparison-cards' }, ...rows.map(row =>
      el('article', { className: 'item stack compact' }, el('h4', {}, row.channel.title || row.channel.id),
        ...comparisonMetrics.map(([label, show]) => el('p', {}, label + ' · ' + show(row))))));
    return [el('section', { className: 'card stack' }, el('h3', {}, '채널 비교'), table, cards,
      el('h4', {}, '히트 영상 공통 키워드'), keywordButtons(sharedHitKeywords))];
  }

  async function render() {
    const showing = analyses.length ? analyses : getKey() ? [] : [example];
    const [following, observations] = await Promise.all([db.all('channels'), db.all('channelObs')]);
    const followIds = new Set(following.map(({ id }) => id));
    const history = id => observations.filter(entry => entry.channelId === id);
    results.replaceChildren(...showing.flatMap(analysis => [
      channelCard(analysis, followIds.has(analysis.channel.id), analysis.isSample ? [] : history(analysis.channel.id)),
      channelDetails(analysis)
    ]));
    if (showing.length > 1) results.prepend(...comparison());
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const requested = fields.map(({ label, input }) => ({ label, ref: input.value.trim() })).filter(({ ref }) => ref);
    if (!requested.length) {
      status.textContent = '분석할 채널을 한 개 이상 입력하세요.';
      return;
    }
    submit.disabled = true;
    try {
      if (!await requireKey()) return;
      status.textContent = '최근 업로드를 불러오는 중…';
      results.replaceChildren(skeleton(3));
      const unique = new Map();
      const errors = [];
      for (const { label, ref } of requested) {
        try {
          const analysis = await fetchAnalysis(ref);
          if (!unique.has(analysis.channel.id)) unique.set(analysis.channel.id, analysis);
        } catch (error) {
          errors.push(label + ' · ' + error.message);
        }
      }
      analyses = [...unique.values()];
      await render();
      status.textContent = ['채널 ' + analyses.length + '개 분석', ...errors].join(' / ');
    } catch (error) {
      results.replaceChildren(errorBox(error));
    } finally {
      submit.disabled = false;
    }
  });

  return { node: root, refresh: () => render().catch(error => { status.textContent = error.message; }), setChannel(value) {
    fields[0].input.value = value;
    fields[0].input.focus();
  } };
}
