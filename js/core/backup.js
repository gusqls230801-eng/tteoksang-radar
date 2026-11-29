const settingKeys = ['model', 'region', 'language'];
const secretKeys = new Set(['tt.ytkey', 'tt.geminikey', 'ytkey', 'youtubekey', 'geminikey', 'apikey', 'api_key']);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const stripSecrets = (key, value) => secretKeys.has(key.toLowerCase()) ? undefined : value;
const channelId = value => typeof value === 'string' && /^UC[\w-]+$/.test(value);
const dateKey = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const folderId = value => typeof value === 'string' && value.trim().length > 0;
const nonnegative = value => Number.isFinite(value) && value >= 0;
const optionalRecords = {
  channelFolders: item => folderId(item.id) && typeof item.name === 'string' && item.name.trim().length > 0,
  channels: item => channelId(item.id) && typeof item.title === 'string' &&
    (item.folderId == null || folderId(item.folderId)) &&
    (item.lastCheckedAt === undefined || timestamp(item.lastCheckedAt)) &&
    (item.unavailable === undefined || typeof item.unavailable === 'boolean'),
  channelObs: item => channelId(item.channelId) && (item.date === undefined || dateKey(item.date)) && timestamp(item.at) &&
    nonnegative(item.views) && (item.subs === null || nonnegative(item.subs)) &&
    (item.videoCount === undefined || nonnegative(item.videoCount)),
  signals: item => dateKey(item.date) && typeof item.source === 'string' && isRecord(item.counts) &&
    Object.values(item.counts).every(value => Number.isSafeInteger(value) && value > 0)
};

function observationsFrom(data) {
  return Object.fromEntries(Object.keys(optionalRecords).filter(key => Object.hasOwn(data, key)).map(key => [key, data[key]]));
}

function publicSettings(settings) {
  return Object.fromEntries(settingKeys.filter(key => typeof settings[key] === 'string').map(key => [key, settings[key]]));
}

function validExperiment(exp) {
  return isRecord(exp) && typeof exp.id === 'string' && exp.id.length > 0 &&
    typeof exp.createdAt === 'string' && Number.isFinite(Date.parse(exp.createdAt)) &&
    Array.isArray(exp.titles) && exp.titles.length > 0 && exp.titles.length <= 5 &&
    exp.titles.every(title => typeof title === 'string' && title.trim()) &&
    typeof exp.chosenTitle === 'string' && Number.isSafeInteger(exp.subs) && exp.subs >= 0 &&
    ['shorts', 'long'].includes(exp.format) &&
    Array.isArray(exp.queries) && exp.queries.every(query => typeof query?.q === 'string' &&
      ['suggest', 'ai', 'manual'].includes(query.source)) &&
    isRecord(exp.results) && Object.values(exp.results).every(isRecord) &&
    Array.isArray(exp.aiTitles) && isRecord(exp.checks);
}

export function exportData({ experiments, settings, ...data }) {
  return JSON.stringify({ app: 'tteoksang', version: 1, exportedAt: new Date().toISOString(),
    experiments, settings: publicSettings(settings), ...observationsFrom(data) }, stripSecrets, 2);
}

export function importData(text) {
  let data;
  try {
    data = JSON.parse(text, stripSecrets);
  } catch {
    throw new Error('백업 파일 형식이 아닙니다');
  }
  if (data?.app !== 'tteoksang' || data.version !== 1 || !Array.isArray(data.experiments) ||
      !data.experiments.every(validExperiment) || !isRecord(data.settings)) throw new Error('백업 파일 형식이 아닙니다');
  const records = observationsFrom(data);
  for (const [key, items] of Object.entries(records)) {
    if (!Array.isArray(items) || !items.every(item => isRecord(item) && optionalRecords[key](item))) {
      throw new Error('백업 파일 형식이 아닙니다');
    }
  }
  return { experiments: data.experiments, settings: publicSettings(data.settings), ...records };
}
