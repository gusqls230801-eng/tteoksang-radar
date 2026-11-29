export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}

export function button(label, click, props = {}) {
  const node = el('button', { type: 'button', ...props }, label);
  node.addEventListener('click', click);
  return node;
}

export const estimateBadge = () => el('span', { className: 'badge' }, '추정');
export const number = value => Number(value).toLocaleString('ko-KR');
export const percent = value => Math.round(value * 100) + '%';

export function statusLine() {
  const node = el('p', { className: 'status', role: 'status' });
  return node;
}

export function download(name, href) {
  el('a', { href, download: name }).click();
}
