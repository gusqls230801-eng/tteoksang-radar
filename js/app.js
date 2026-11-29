import sample from '../sample/sample.json' with { type: 'json' };
import { createGemini, defaultModel } from './api/gemini.js';
import { createSuggest } from './api/suggest.js';
import { createYoutube } from './api/youtube.js';
import { resolvePage } from './core/discovery.js';
import { createQuota } from './core/quota.js';
import { openDb } from './db.js';
import { createChannelPage } from './pages/channel.js';
import { createGolden } from './pages/golden.js';
import { createHome } from './pages/home.js';
import { createLab } from './pages/lab.js';
import { createLedger } from './pages/ledger.js';
import { createSettings, geminiKey, youtubeKey } from './pages/settings.js';
import { createSignal } from './pages/signal.js';
import { createTrending } from './pages/trending.js';
import { createWatch } from './pages/watch.js';
import { errorBox } from './ui/components.js';
import { createKeyDialog, mountShell } from './ui/shell.js';

const main = document.querySelector('#app');

async function start() {
  const db = await openDb();
  await db.pruneSignals();
  const defaults = { model: defaultModel, region: 'KR', language: 'ko' };
  const preferences = { ...defaults };
  const reloadPreferences = async () => Object.assign(preferences, defaults, await db.get('settings', 'preferences'));
  await reloadPreferences();
  const getKey = () => localStorage.getItem(youtubeKey)?.trim();
  const getGeminiKey = () => localStorage.getItem(geminiKey)?.trim();
  const quota = createQuota(localStorage);
  const youtube = createYoutube({ getKey, quota, cache: db, getLocale: () => preferences });
  const gemini = createGemini({ getKey: getGeminiKey, getModel: () => preferences.model, cache: db });
  const suggest = createSuggest();
  let current = 'home';
  let shell;
  const connect = createKeyDialog({
    checkKey: key => youtube.checkKey(key),
    saveKey: key => localStorage.setItem(youtubeKey, key),
    onConnected(resumingAction) {
      shell.update();
      if (!resumingAction) route(current);
      observeConnected();
    }
  });
  const requireKey = async () => Boolean(getKey()) || await connect(true);
  const openLab = title => route('lab', () => lab.setTitle(title));
  const experiment = query => route('lab', () => lab.setQuery(query));
  const openChannel = ref => route('channel', () => channel.setChannel(ref));
  const shared = { db, youtube, sample, getKey, requireKey, getLocale: () => preferences };
  const ledger = createLedger({ ...shared, reloadPreferences });
  const lab = createLab({ ...shared, suggest, gemini, quota, hasGemini: () => Boolean(getGeminiKey()),
    onSaved: () => route('ledger') });
  const settings = createSettings({ ...shared, preferences, quota, storage: localStorage, gemini,
    onReady: () => route('lab'), onSaved: () => { shell.update(); observeConnected(); }, backup: ledger.backup });
  const goSignal = () => route('signal');
  const trending = createTrending({ ...shared, onExperiment: openLab, onChannel: openChannel, onSignal: goSignal });
  const signal = createSignal({ ...shared, onExperiment: experiment,
    onTrending: () => route('trending') });
  const channel = createChannelPage({ ...shared, onExperiment: openLab,
    onKeyword: word => route('signal', () => signal.setSeed(word)) });
  const watch = createWatch({ ...shared, onAnalyze: openChannel });
  const golden = createGolden({ ...shared, suggest, onExperiment: experiment });
  const home = createHome({ ...shared, search, route, onChannel: openChannel, onExperiment: openLab,
    onLedger: id => route('ledger', () => ledger.selectExperiment(id)),
    onTrending: region => route('trending', () => trending.setRegion(region)) });
  const pages = { home, lab, ledger, settings, signal, channel, trending, watch, golden };

  function search({ page, value }) {
    route(page, () => {
      if (page === 'channel') channel.setChannel(value);
      else if (page === 'ledger') ledger.setVideo(value);
      else if (page === 'lab') lab.setTitle(value);
      else if (page === 'golden') golden.setSeed(value);
    });
  }

  function route(requested, prepare) {
    current = resolvePage(requested, { hasKey: Boolean(getKey()) });
    const page = pages[current];
    shell.show(current, page.node);
    prepare?.();
    page.refresh();
  }

  function observeConnected() {
    if (!getKey()) return;
    ledger.refresh();
    watch.observe();
  }

  shell = mountShell({ route, search, hasKey: getKey, connect, storage: localStorage });
  route('home');
  observeConnected();
  navigator.serviceWorker?.register('./sw.js').catch(() => {});
}

start().catch(error => main.replaceChildren(errorBox(error)));
