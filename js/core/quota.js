const dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles',
  year: 'numeric', month: '2-digit', day: '2-digit' });
const key = 'tt.quota';
export const dailyLimit = 10000;
export const searchLimit = dailyLimit * 0.8;

export function ptDay(date = new Date()) {
  return dateFormat.format(date);
}

export function createQuota(storage, now = () => new Date()) {
  function read() {
    const day = ptDay(now());
    try {
      const entry = JSON.parse(storage.getItem(key));
      if (entry?.day === day && Number.isFinite(entry.used) && entry.used >= 0) return entry;
    } catch { /* 저장값이 손상되면 오늘 집계를 새로 시작한다. */ }
    return { day, used: 0, exceeded: false };
  }

  function write(fields) {
    const entry = read();
    storage.setItem(key, JSON.stringify({ ...entry, ...fields(entry) }));
  }

  return {
    used: () => read().used,
    add: units => write(entry => ({ used: entry.used + units })),
    blocked: () => { const entry = read(); return entry.exceeded || entry.used >= searchLimit; },
    exceeded: () => read().exceeded,
    markExceeded: () => write(() => ({ exceeded: true })),
    remainingExperiments: () => {
      const entry = read();
      return entry.exceeded ? 0 : Math.max(0, Math.floor((searchLimit - entry.used) / 310));
    }
  };
}
