const compact = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });

export function koCount(value) {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 1e8) return compact.format(value / 1e8) + '억';
  if (Math.abs(value) >= 1e4) return compact.format(value / 1e4) + '만';
  return integer.format(value);
}

export const koViews = value => Number.isFinite(value) ? '조회수 ' + koCount(value) + '회' : '조회수 —';

export function ago(iso, now = Date.now()) {
  const mins = Math.floor((+now - Date.parse(iso)) / 60000);
  if (!Number.isFinite(mins)) return '—';
  if (mins < 1) return '방금 전';
  for (const [unit, size] of [['개월', 43200], ['주', 10080], ['일', 1440], ['시간', 60], ['분', 1]]) {
    if (mins >= size) return Math.floor(mins / size) + unit + ' 전';
  }
}

export function duration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor(total / 60) % 60;
  const two = value => String(value).padStart(2, '0');
  return (hours ? hours + ':' + two(mins) : mins) + ':' + two(total % 60);
}

export function multiple(value) {
  if (!Number.isFinite(value)) return '—';
  return value < 0.1 ? '×0.1 미만' : '×' + compact.format(value);
}
