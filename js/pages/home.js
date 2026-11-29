import { risingChannels } from '../core/discovery.js';
import { ago } from '../core/format.js';
import { button, el } from '../dom.js';
import { channelCards, chips, errorBox, regions, sampleMark, sectionTitle, skeleton, videoGrid } from '../ui/components.js';
import { icon, searchForm } from '../ui/shell.js';

const features = [
  ['trending', '급상승 영상', '지역별 인기 차트에서 반응이 큰 영상을 찾으세요.'],
  ['golden', '황금 키워드', '수요와 경쟁을 비교해 실험할 키워드를 고르세요.'],
  ['lab', '제목 실험실', '검색 화면에서 내 제목의 예상 위치를 살펴보세요.'],
  ['channel', '채널 분석', '히트 영상과 업로드 패턴을 한눈에 비교하세요.']
];

export function createHome({ db, youtube, sample, getKey, getLocale, search, route,
  onChannel, onExperiment, onLedger, onTrending }) {
  const charts = el('div', { className: 'stack home-charts' });
  const recent = el('section', { className: 'stack', hidden: true });
  const note = el('small', { className: 'data-note' });
  const heading = el('div', { className: 'section-title' });
  const node = el('section', { className: 'stack page home-page' },
    el('section', { className: 'hero stack' }, el('h1', {}, '뜰 영상을 먼저 찾고, 내 제목으로 검증하세요.'), searchForm(search, { hero: true })),
    el('div', { className: 'feature-grid' }, ...features.map(([page, title, description]) => {
      const tile = button(el('div', { className: 'stack compact' }, el('strong', {}, title), el('small', {}, description)), () => route(page),
        { className: 'feature' });
      tile.prepend(el('span', { className: 'feature-icon' }, icon(page)));
      return tile;
    })),
    el('section', { className: 'stack' }, heading, charts), recent, note);
  const preferredRegion = getLocale().region;
  let region = sample.popular[preferredRegion] ? preferredRegion : 'KR';
  let revision = 0;

  async function refresh() {
    const id = ++revision;
    const isSample = !getKey();
    const now = isSample ? Date.parse(sample.collectedAt) : Date.now();
    heading.replaceChildren(el('h2', {}, '지금 인기 영상', ...sampleMark(isSample)), el('div', { className: 'actions' },
      chips(regions, region, value => { region = value; refresh(); }, '국가'),
      button('전체 보기 →', () => onTrending(region), { className: 'quiet' })));
    charts.replaceChildren(skeleton(5));
    const date = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' });
    note.replaceChildren('데이터 기준 · ' + date.format(now) + (isSample ? ' 수집' : ' 조회 · 당일 캐시 사용'));
    const [popular, records] = await Promise.allSettled([
      isSample ? sample.popular[region] : youtube.mostPopular(undefined, { region }),
      db.all('experiments')
    ]);
    if (id !== revision) return;
    if (popular.status === 'fulfilled') {
      const videos = popular.value;
      charts.replaceChildren(videoGrid(videos.slice(0, 5), (video, index) => ({
        rank: index + 1, now,
        action: { label: '이 주제로 실험', run: () => onExperiment(video.title) }
      }), 5),
      sectionTitle(el('h2', {}, '뜨는 채널', ...sampleMark(isSample))),
      channelCards(risingChannels(videos).slice(0, 5), { choose: onChannel }));
    } else charts.replaceChildren(errorBox(popular.reason));
    const experiments = records.status === 'fulfilled' ? records.value.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3) : [];
    recent.hidden = !experiments.length;
    recent.replaceChildren(sectionTitle('최근 내 실험'), el('div', { className: 'form-grid' },
      ...experiments.map(exp => button(el('div', { className: 'stack compact' }, el('strong', {}, exp.chosenTitle),
        el('small', {}, ago(exp.createdAt))), () => onLedger(exp.id), { className: 'feature' }))));
  }
  return { node, refresh };
}
