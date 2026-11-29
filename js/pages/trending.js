import { risingChannels } from '../core/discovery.js';
import { koCount, multiple } from '../core/format.js';
import { extractSeeds } from '../core/text.js';
import { button, el } from '../dom.js';
import { channelCards, chips, errorBox, regions, sampleMark, sectionTitle, skeleton, videoGrid } from '../ui/components.js';

export const categories = [['', '전체'], ['24', '엔터테인먼트'], ['22', '인물·블로그'], ['26', '노하우·스타일'],
  ['20', '게임'], ['10', '음악'], ['27', '교육'], ['28', '과학·기술'], ['17', '스포츠']];

export function trendingItems(videos, format, order, now = Date.now()) {
  const selected = videos.filter(video => format === 'all' ||
    (format === 'shorts' ? video.durationSec <= 60 : video.durationSec > 60));
  return selected.map(video => {
    const age = (now - Date.parse(video.publishedAt)) / 86400000;
    return { ...video, ratio: video.subs > 0 && video.views > 0 ? video.views / video.subs : null,
      daily: Number.isFinite(age) ? video.views / Math.max(1, age) : null };
  }).sort((a, b) => (b[order] ?? -1) - (a[order] ?? -1));
}

const formats = [['all', '전체'], ['shorts', '쇼츠'], ['long', '롱폼']];
const orders = [['views', '조회수'], ['daily', '일평균'], ['ratio', '구독자 대비 배수']];
const select = (values, name) => el('select', { ariaLabel: name }, ...values.map(([value, label]) =>
  el('option', { value }, label)));

export function createTrending({ youtube, sample, getKey, getLocale, requireKey, onExperiment, onChannel, onSignal }) {
  const root = el('section', { className: 'stack page' });
  const filters = el('div', { className: 'filterbar' });
  const list = el('div', { className: 'stack' });
  const heading = el('h2');
  const sampleNote = el('small', {}, '샘플에는 카테고리 구분이 없어 전체 영상만 볼 수 있습니다.');
  const category = select(categories, '카테고리');
  const order = select(orders, '정렬');
  const preferredRegion = getLocale().region;
  let region = sample.popular[preferredRegion] ? preferredRegion : 'KR';
  let format = 'all';
  let videos = [];
  let requestId = 0;
  let isSample = true;
  let loading = false;

  function renderFilters() {
    filters.replaceChildren(chips(formats, format, value => { format = value; renderFilters(); render(); }, '영상 형식'),
      chips(regions, region, value => { region = value; refresh(); }, '국가'), category, order);
  }

  function render() {
    if (loading) return;
    const now = isSample ? Date.parse(sample.collectedAt) : Date.now();
    const items = trendingItems(videos, format, order.value, now);
    list.replaceChildren(videoGrid(items, (video, index) => ({
      rank: index + 1, now,
      detail: '일평균 ' + koCount(video.daily) + ' · 구독자의 ' + multiple(video.ratio),
      action: { label: '이 주제로 실험', run: () => onExperiment(extractSeeds(video.title).join(' ') || video.title) }
    })), sectionTitle(el('h2', {}, '뜨는 채널', ...sampleMark(isSample))),
    channelCards(risingChannels(items).slice(0, 10), { choose: onChannel }));
  }

  async function refresh() {
    const id = ++requestId;
    isSample = !getKey();
    heading.replaceChildren('급상승 영상', ...sampleMark(isSample));
    sampleNote.hidden = !isSample;
    loading = true;
    renderFilters();
    list.replaceChildren(skeleton());
    try {
      const response = isSample ? sample.popular[region] : await youtube.mostPopular(category.value || undefined, { region });
      if (id !== requestId) return;
      videos = response;
      loading = false;
      render();
    } catch (error) {
      if (id === requestId) {
        loading = false;
        videos = [];
        list.replaceChildren(errorBox(error));
      }
    }
  }

  category.addEventListener('change', async () => {
    const requested = category.value;
    if (requested && !await requireKey()) {
      category.value = '';
      return;
    }
    refresh();
  });
  order.addEventListener('change', render);
  root.append(sectionTitle(heading),
    el('div', { className: 'chips' }, button('인기 영상', () => refresh(), { ariaPressed: 'true' }),
      button('키워드 시그널', onSignal)), filters, list,
    el('div', { className: 'data-note' }, el('small', {},
      '증가량은 같은 영상을 두 번째 기록한 뒤부터 계산합니다. 지금은 인기 차트의 현재 조회수 순입니다.'), sampleNote));
  return { node: root, refresh, setRegion(value) { region = value; category.value = ''; } };
}
