import { el } from '../dom.js';

export function svg(tag, attrs = {}, label) {
  const node = document.createElementNS('http:' + '//www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  if (label !== undefined) node.textContent = label;
  return node;
}

export function chartLabels(root, width, height) {
  const labels = el('div', { className: 'chart-labels', ariaHidden: 'true' });
  const node = el('div', { className: 'labeled-chart' }, root, labels);
  return { node, add(text, x, y, className = '') {
    const label = el('span', { className: 'chart-label ' + className }, text);
    label.style.setProperty('--chart-x', (x / width * 100) + '%');
    label.style.top = (y / height * 100) + '%';
    labels.append(label);
    return label;
  } };
}

export function chart(viewBox, label, className = 'chart') {
  return svg('svg', { viewBox, role: 'img', 'aria-label': label, class: className });
}

export function bar(value, max, label, start = 0, tone = 'chart-accent') {
  const root = chart('0 0 300 12', label, 'chart chart-bar');
  root.setAttribute('preserveAspectRatio', 'none');
  const scale = x => Math.min(300, Math.max(0, (x / (max || 1)) * 300));
  const left = scale(start);
  root.append(svg('rect', { width: 300, height: 12, rx: 6, class: 'chart-track' }),
    svg('rect', { x: left, width: Math.max(0, scale(value) - left), height: 12, rx: 6, class: tone }));
  return root;
}

export function rankGauge(rank) {
  const root = chart('0 0 320 42', '예상 순위 1~20위 눈금');
  for (let i = 1; i <= 20; i++) {
    root.append(svg('rect', { x: (i - 1) * 16, y: 4, width: 13, height: 16, rx: 3,
      class: i >= rank.low && i <= rank.high ? 'chart-accent' : 'chart-track' }));
  }
  for (const [rankNo, x] of [[1, 7], [5, 71], [10, 151], [15, 231], [20, 311]]) {
    root.append(svg('text', { x, y: 37, 'text-anchor': 'middle' }, String(rankNo)));
  }
  return root;
}

export function donut(ratio, label, center = ratio == null ? '—' : Math.round(ratio * 100) + '%') {
  const root = chart('0 0 112 112', label, 'chart donut');
  const props = { cx: 56, cy: 56, r: 44, 'stroke-width': 10, fill: 'none', pathLength: 100 };
  root.append(svg('circle', { ...props, class: 'donut-track' }),
    svg('circle', { ...props, class: 'donut-value', transform: 'rotate(-90 56 56)',
      'stroke-dasharray': Math.max(0, Math.min(100, ratio * 100)) + ' 100' }),
    svg('text', { x: 56, y: 63, 'text-anchor': 'middle' }, center));
  return root;
}

export function heatmap(values) {
  const max = Math.max(1, ...values.flat());
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  const root = el('div', { className: 'heatmap', role: 'img', ariaLabel: '한국 시간 요일과 시간별 업로드 횟수' });
  for (const hour of [0, 4, 8, 12, 16, 20, 23]) {
    const hourLabel = el('span', { className: 'chart-label heatmap-hour' }, hour + '시');
    hourLabel.style.gridColumnStart = String(hour + 2);
    root.append(hourLabel);
  }
  days.forEach((day, index) => {
    root.append(el('span', { className: 'chart-label heatmap-day' }, day));
    values[index].forEach((value, hour) => {
      const cell = el('span', { className: value ? 'heatmap-cell has-uploads' : 'heatmap-cell',
        title: day + '요일 ' + hour + '시 · ' + value + '개' });
      if (value) cell.style.opacity = String(.25 + .75 * value / max);
      root.append(cell);
    });
  });
  return root;
}
