import { ago, koViews } from './core/format.js';
import { el } from './dom.js';

export function previewRows(results, title, thumb, rank, channelTitle = '내 채널', { now = Date.now() } = {}) {
  const items = results.map(video => ({ title: video.title, channel: video.channelTitle,
    detail: koViews(video.views) + (video.publishedAt ? ' · ' + ago(video.publishedAt, now) : ''), image: video.thumb }));
  const index = Math.max(0, Math.min(items.length, Math.round(rank.mid) - 1));
  items.splice(index, 0, { title, channel: channelTitle, detail: '방금 전', image: thumb, own: true });
  return items;
}

export function renderPreview(rows, mode) {
  const list = el('ol', { className: 'preview ' + (mode === 'pc' ? 'preview-pc' : 'preview-mobile') });
  for (const row of rows) {
    const image = row.image ? el('img', { src: row.image, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer',
      className: 'preview-thumb' }) : el('div', { className: 'preview-thumb' }, '썸네일');
    const title = el('strong', { className: 'preview-title' }, row.title);
    const detail = el('div', { className: 'preview-copy' }, title, el('small', {}, row.channel + ' · ' + row.detail));
    if (row.own) detail.append(el('span', { className: 'badge' }, '내 영상(예상)'));
    list.append(el('li', { className: row.own ? 'own' : '' }, image, detail));
  }
  return list;
}
