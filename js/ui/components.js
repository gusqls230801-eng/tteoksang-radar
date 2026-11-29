import { ago, duration, koCount, koViews, multiple } from '../core/format.js';
import { button, el } from '../dom.js';

export const regions = [['KR', 'KR'], ['US', 'US'], ['JP', 'JP']];
export const sampleBadge = () => el('span', { className: 'badge sample' }, '샘플');
export const sampleMark = on => on ? [sampleBadge()] : [];
export const sectionTitle = (title, ...tools) => el('div', { className: 'section-title' },
  typeof title === 'string' ? el('h2', {}, title) : title, ...tools);
export const empty = message => el('p', { className: 'empty' }, message);
export const errorBox = error => el('p', { className: 'error-box', role: 'alert' }, error.message || String(error));
export const why = explanation => el('details', { className: 'why' }, el('summary', {}, '왜 이 숫자?'), el('p', {}, explanation));

export function chips(options, active, change, label) {
  return el('div', { className: 'chips', role: 'group', ariaLabel: label },
    ...options.map(([value, title]) => button(title, () => change(value), { ariaPressed: String(value === active) })));
}

export function avatar({ id = '', title = '', image, large = false }) {
  const hash = [...String(id ?? '')].reduce((value, char) => (value * 31 + char.codePointAt(0)) >>> 0, 0);
  const node = el('span', { className: 'avatar tone-' + (hash % 6) + (large ? ' avatar-large' : ''), ariaHidden: 'true' },
    [...String(title ?? '').trim()][0] || '·');
  if (image) {
    const picture = el('img', { src: image, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
    picture.addEventListener('error', () => picture.remove());
    node.append(picture);
  }
  return node;
}

export function videoCard(video, { rank, badge, detail, action, now = Date.now() } = {}) {
  const thumb = el('div', { className: 'video-thumb' },
    ...(video.thumb ? [el('img', { src: video.thumb, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' })] : []),
    ...(rank ? [el('span', { className: 'rank-label' + (rank === 1 ? ' rank-first' : '') }, String(rank))] : []),
    ...(badge ? [el('span', { className: 'video-extra' }, badge)] : []),
    el('span', { className: 'time-label' }, duration(video.durationSec)));
  const info = el('div', { className: 'video-info' },
    avatar({ id: video.channelId, title: video.channelTitle, image: video.channelThumb }),
    el('div', {}, el('strong', { className: 'video-title', title: video.title }, video.title),
      el('small', {}, video.channelTitle),
      el('small', {}, koViews(video.views) + ' · ' + ago(video.publishedAt, now)),
      ...(detail ? [el('small', { className: 'video-detail' }, detail)] : [])));
  return el('article', { className: 'video-card' }, thumb, info,
    ...(action ? [button(action.label, action.run, { className: 'quiet' })] : []));
}

export function videoGrid(videos, options = {}, columns = 4) {
  if (!videos.length) return empty('표시할 영상이 없습니다.');
  return el('div', { className: 'video-grid grid-' + columns }, ...videos.map((video, index) =>
    videoCard(video, typeof options === 'function' ? options(video, index) : options)));
}

export function channelCards(channels, { choose } = {}) {
  if (!channels.length) return empty('공개 구독자 1,000명 이상인 채널이 없습니다.');
  return el('div', { className: 'channel-grid' }, ...channels.map(row => {
    const name = row.channelTitle || row.channelId;
    const card = el('button', { type: 'button', className: 'channel-round' },
      avatar({ id: row.channelId, title: name, image: row.best.channelThumb, large: true }),
      el('strong', { title: name }, name),
      el('small', { className: 'channel-subs' }, '구독자 ' + koCount(row.subs) + '명'),
      el('span', { className: 'multiple' }, el('span', { className: 'multiple-prefix' }, '구독자의 '), multiple(row.multiple)));
    card.addEventListener('click', () => choose(row.channelId));
    return card;
  }));
}

export function kpi(label, value, ...extras) {
  return el('div', { className: 'kpi' }, el('small', {}, label), el('strong', {}, value), ...extras);
}

export function skeleton(columns = 4) {
  return el('div', { className: 'video-grid grid-' + columns, role: 'status', ariaLabel: '데이터를 불러오는 중' },
    ...Array.from({ length: columns }, () => el('div', { className: 'skeleton' })));
}
