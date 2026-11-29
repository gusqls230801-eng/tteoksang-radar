import { channelLimit, observeChannels, watchSummary } from '../core/watch.js';
import { koCount } from '../core/format.js';
import { button, el, number, statusLine } from '../dom.js';
import { avatar, chips, empty, sampleMark } from '../ui/components.js';

const columns = ['채널', '구독자', '최근 증감', '일평균 순증', '관측 횟수', '첫 관측일', '폴더 이동'];
const day = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'short' });
const time = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' });
const signed = value => Number.isFinite(value) ? (value > 0 ? '+' : '') + number(Math.round(value * 10) / 10) + '명' : '—';

export function observationChart(history, field, label, doc = document) {
  function notice(text) {
    const message = doc.createElement('p');
    message.append(text);
    return message;
  }
  if (history.length < 2) return notice('관측 ' + history.length + '회 — 2회 이상 쌓이면 증감을 보여 줍니다');
  const values = history.map(record => record[field]).filter(Number.isFinite);
  if (values.length < 2) return notice(label + ' 공개 관측값이 2개 이상 필요합니다.');

  const width = 460, height = 172;
  const left = 104, right = width - 14, top = 17, bottom = 150;
  const min = Math.min(...values), max = Math.max(...values);
  const first = Date.parse(history[0].at), last = Date.parse(history.at(-1).at);
  const x = at => left + (right - left) * (Date.parse(at) - first) / (last - first || 1);
  const y = value => top + (bottom - top) * (max === min ? .5 : (max - value) / (max - min));
  function svgNode(tag, attrs, text) {
    const node = doc.createElementNS('http' + '://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const svg = svgNode('svg', { class: 'observation-chart', viewBox: `0 0 ${width} ${height}`, role: 'img',
    'aria-label': label + ' 관측 그래프, 최솟값 ' + number(min) + ', 최댓값 ' + number(max) });
  for (const value of min === max ? [min] : [max, min]) {
    svg.append(svgNode('line', { x1: left, x2: right, y1: y(value), y2: y(value), class: 'observation-grid' }),
      svgNode('text', { x: left - 7, y: y(value), 'text-anchor': 'end', 'dominant-baseline': 'middle' }, number(value)));
  }
  const points = [];
  let path = '';
  let command = 'M';
  for (const record of history) {
    if (!Number.isFinite(record[field])) {
      command = 'M';
      continue;
    }
    const cx = x(record.at), cy = y(record[field]);
    path += `${command}${cx},${cy} `;
    command = 'L';
    points.push({ cx, cy });
  }
  svg.append(svgNode('path', { d: path, class: 'observation-line' }));
  for (const point of points) svg.append(svgNode('circle', { ...point, r: 2, class: 'observation-point' }));
  return svg;
}

export function createWatch({ db, youtube, getKey, onAnalyze, sample, requireKey }) {
  const status = statusLine();
  const folderName = el('input', { required: true, maxLength: 60 });
  const folderForm = el('form', { className: 'actions' }, el('label', { className: 'field' }, '새 폴더 이름', folderName),
    el('button', { type: 'submit' }, '폴더 만들기'));
  const listing = el('div', { className: 'stack' });
  const detail = el('section', { className: 'card stack', hidden: true, tabIndex: -1 });
  const observeButton = button('지금 관측', async () => {
    if (await requireKey()) await observe();
  });
  const node = el('section', { className: 'stack page' },
    el('div', { className: 'section-title' }, el('h2', {}, '관심 채널'), observeButton),
    el('div', { className: 'card stack' },
      el('p', {}, '같은 채널은 6시간 간격으로 관측하며 기록은 365일 동안 보관합니다.'),
      el('small', {}, '유튜브 공개 구독자 수는 반올림 값이라 작은 변화는 0으로 보일 수 있습니다. 비공개 구독자 수는 표시할 수 없습니다.'),
      folderForm), status, el('div', { className: 'split watch-split' }, listing, detail));
  let selected;
  let activeFolder = 'all';
  let run;
  let rendered = 0;

  async function update(work, message) {
    try {
      await work();
      await render();
      status.textContent = message;
    } catch (error) {
      status.textContent = error.message;
    }
  }

  folderForm.addEventListener('submit', event => {
    event.preventDefault();
    const name = folderName.value.trim();
    if (!name) return;
    const id = crypto.randomUUID();
    update(async () => {
      await db.put('channelFolders', id, { id, name });
      folderName.value = '';
    }, '폴더를 만들었습니다.');
  });

  function folderControls(folder) {
    if (!folder.id) return [];
    const name = el('input', { value: folder.name, required: true, maxLength: 60 });
    const form = el('form', { className: 'actions' }, el('label', { className: 'field' }, '폴더 이름', name),
      el('button', { type: 'submit' }, '이름 바꾸기'),
      button('폴더 삭제', () => update(() => db.deleteChannelFolder(folder.id), '폴더를 삭제했습니다. 소속 채널은 미분류로 옮겼습니다.')));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const value = name.value.trim();
      if (value) update(() => db.renameChannelFolder(folder.id, value), '폴더 이름을 바꿨습니다.');
    });
    return [form];
  }

  function showDetail(channel, summary) {
    detail.hidden = false;
    detail.replaceChildren(el('div', { className: 'actions' }, el('h3', {}, channel.title || channel.id, ...sampleMark(channel.isSample)),
      button('이 채널 분석', () => onAnalyze(channel.id)),
      ...(channel.isSample ? [] :
        [button('관심 채널 해제', () => update(() => db.del('channels', channel.id), '관심 채널을 해제했습니다.'))])),
    ...(summary.status ? [el('p', {}, summary.status)] : []),
    ...(summary.latest ? [el('p', {}, '최근 관측 ' + time.format(Date.parse(summary.latest.at)) + ' · 영상 수 ' +
      (Number.isFinite(summary.latest.videoCount) ? koCount(summary.latest.videoCount) + '개' : '—'))] : []));
    if (summary.history.length < 2) {
      detail.append(observationChart(summary.history, 'subs', '구독자'));
      return;
    }
    detail.append(el('small', {}, time.format(Date.parse(summary.first.at)) + ' ~ ' +
      time.format(Date.parse(summary.latest.at)) + ' (한국 시간)'));
    for (const [field, label] of [['subs', '구독자'], ['views', '총 조회']]) {
      detail.append(el('section', { className: 'stack compact' }, el('h4', {}, label), observationChart(summary.history, field, label)));
    }
  }

  function channelRow(channel, folders, summary) {
    const name = channel.title || channel.id;
    const select = el('select', { ariaLabel: name + ' 폴더 이동' }, ...folders.map(folder =>
      el('option', { value: folder.id ?? '', selected: folder.id === channel.folderId }, folder.name)));
    select.addEventListener('change', () => update(() => db.moveFollowedChannel(channel.id, select.value || null), '채널을 옮겼습니다.'));
    const show = () => {
      selected = channel.id;
      showDetail(channel, summary);
      detail.focus();
    };
    const choose = button(el('span', { className: 'watch-name' },
      avatar({ id: channel.id, title: name, image: channel.thumb }), el('span', {}, name)), show, { className: 'quiet' });
    const subsCount = summary.latest ? summary.latest.subs : channel.subs;
    const subscriberCount = Number.isFinite(subsCount) ? koCount(subsCount) + '명' : subsCount === null ? '비공개' : '—';
    const { subs } = summary.delta;
    const row = el('tr', { className: 'watch-row' },
      el('th', { scope: 'row' }, choose, ...(summary.status ? [el('small', {}, summary.status)] : [])),
      ...[subscriberCount, signed(subs?.delta), signed(subs?.perDay), summary.history.length + '회',
        summary.first ? day.format(Date.parse(summary.first.at)) : '—', channel.isSample ? '—' : select].map((value, index) =>
        el('td', {}, el('span', { className: 'watch-cell-label', ariaHidden: 'true' }, columns[index + 1]), value)));
    row.addEventListener('click', event => {
      if (!event.target.closest('button, select')) show();
    });
    return row;
  }

  async function render() {
    const revision = ++rendered;
    const [channels, stored, history] = await Promise.all([db.all('channels'), db.all('channelFolders'), db.all('channelObs')]);
    if (revision !== rendered) return;
    const folders = [{ id: null, name: '미분류' }, ...stored.sort((a, b) => a.name.localeCompare(b.name, 'ko'))];
    const ids = new Set(stored.map(({ id }) => id));
    const showing = channels.length || getKey() ? channels : [{ ...sample.channel.channel, isSample: true }];
    const rows = showing.map(channel => {
      const folderId = ids.has(channel.folderId) ? channel.folderId : null;
      const observed = channel.isSample ? [{ ...channel, channelId: channel.id, at: sample.collectedAt }] : history;
      return { channel: { ...channel, folderId },
        summary: watchSummary(channel, observed, channel.isSample ? Date.parse(sample.collectedAt) : Date.now()) };
    });
    const filter = [['all', '전체'], ...folders.map(folder => [folder.id ?? 'unfiled', folder.name])];
    if (!filter.some(([key]) => key === activeFolder)) activeFolder = 'all';
    const visible = folders.filter(folder => activeFolder === 'all' || (folder.id ?? 'unfiled') === activeFolder);
    listing.replaceChildren(chips(filter, activeFolder, value => {
      activeFolder = value;
      selected = undefined;
      render().catch(error => { status.textContent = error.message; });
    }, '관심 채널 폴더'), el('small', {}, '저장한 채널 ' + channels.length + '개 / 최대 ' + channelLimit + '개'),
      ...visible.map(folder => {
        const members = rows.filter(({ channel }) => channel.folderId === folder.id);
        const table = el('table', { className: 'signal-table watch-table', ariaLabel: folder.name + ' 관심 채널' },
          el('thead', {}, el('tr', {}, ...columns.map(label => el('th', { scope: 'col' }, label)))),
          el('tbody', {}, ...members.map(({ channel, summary }) => channelRow(channel, folders, summary))));
        return el('section', { className: 'card stack compact' },
          el('h4', {}, folder.name, ...sampleMark(members.some(({ channel }) => channel.isSample))), ...folderControls(folder),
          members.length ? table : empty('저장한 채널이 없습니다.'));
      }));
    const visibleIds = new Set(visible.map(folder => folder.id));
    const current = rows.find(({ channel }) => visibleIds.has(channel.folderId) && (!selected || channel.id === selected));
    if (current) showDetail(current.channel, current.summary);
    else detail.hidden = true;
  }

  function observe() {
    if (run) return run;
    observeButton.disabled = true;
    const check = () => observeChannels({ db, youtube });
    run = (async () => {
      if (!getKey()) return db.pruneChannelObservations();
      status.textContent = '관심 채널을 관측하는 중…';
      const locks = globalThis.navigator?.locks;
      const { observed, unavailable } = await (locks ? locks.request('tteoksang-channel-observation', check) : check());
      status.textContent = observed || unavailable ? '관측 ' + observed + '개 · 확인 불가 ' + unavailable + '개' :
        '지금 관측할 채널이 없습니다. 같은 채널은 6시간 뒤에 다시 관측할 수 있습니다.';
      if (!node.hidden) await render();
    })().catch(error => { status.textContent = error.message; }).finally(() => {
      observeButton.disabled = false;
      run = undefined;
    });
    return run;
  }

  return { node, refresh: () => render().catch(error => { status.textContent = error.message; }), observe };
}
