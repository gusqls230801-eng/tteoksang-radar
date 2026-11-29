import { assertChannelCapacity, observationInterval, observationRetention, unfileChannels } from './core/watch.js';

const stores = ['cache', 'experiments', 'settings', 'signals', 'channels', 'channelObs', 'channelFolders'];
const observationKey = ({ channelId, at }) => [channelId, Date.parse(at)];

export async function openDb() {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open('tteoksang', 4);
    request.onupgradeneeded = event => {
      for (const name of stores) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
      }
      if (event.oldVersion < 3) return;
      const observations = request.transaction.objectStore('channelObs');
      const scan = observations.openCursor();
      scan.onsuccess = () => {
        const cursor = scan.result;
        if (!cursor) return;
        if (typeof cursor.key[1] === 'string') {
          const value = cursor.value;
          cursor.delete();
          if (Number.isFinite(Date.parse(value.at))) observations.put(value, observationKey(value));
        }
        cursor.continue();
      };
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('브라우저 저장소를 열 수 없습니다.'));
  });
  database.onversionchange = () => database.close();

  function transaction(names, mode, work) {
    return new Promise((resolve, reject) => {
      const tx = database.transaction(names, mode);
      let request;
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(new Error('브라우저 저장 작업을 완료하지 못했습니다.'));
      function fail(error) {
        tx.abort();
        reject(error);
      }
      try {
        request = work(name => tx.objectStore(name), fail);
      } catch (error) {
        fail(error);
      }
    });
  }

  function saveOnce(name, key, value) {
    return transaction(name, 'readwrite', get => {
      const store = get(name);
      const request = store.get(key);
      request.onsuccess = () => {
        if (!request.result) store.put(value, key);
      };
    });
  }

  function prune(name, expired) {
    return transaction(name, 'readwrite', get => {
      const request = get(name).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (expired(cursor.value)) cursor.delete();
        cursor.continue();
      };
    });
  }

  return {
    get: (store, key) => transaction(store, 'readonly', get => get(store).get(key)),
    put: (store, key, value) => transaction(store, 'readwrite', get => get(store).put(value, key)),
    all: store => transaction(store, 'readonly', get => get(store).getAll()),
    entries: async store => {
      let keys;
      const values = await transaction(store, 'readonly', get => {
        const objectStore = get(store);
        keys = objectStore.getAllKeys();
        return objectStore.getAll();
      });
      return keys.result.map((key, index) => [key, values[index]]);
    },
    del: (store, key) => transaction(store, 'readwrite', get => get(store).delete(key)),
    saveSignal: (key, observation) => saveOnce('signals', key, observation),
    pruneSignals: (now = Date.now()) => {
      const cutoff = new Date(now - 30 * 86400000 + 9 * 3600000).toISOString().slice(0, 10);
      return prune('signals', value => value.date < cutoff);
    },
    addFollowedChannel: channel => transaction('channels', 'readwrite', (get, fail) => {
      const store = get('channels');
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        try {
          assertChannelCapacity(keys.result, [channel.id]);
          if (!keys.result.includes(channel.id)) store.add({ id: channel.id, title: channel.title, folderId: null }, channel.id);
        } catch (error) { fail(error); }
      };
    }),
    renameChannelFolder: (id, name) => transaction('channelFolders', 'readwrite', get => {
      const store = get('channelFolders');
      const request = store.get(id);
      request.onsuccess = () => { if (request.result) store.put({ id, name }, id); };
    }),
    deleteChannelFolder: id => transaction(['channelFolders', 'channels'], 'readwrite', get => {
      get('channelFolders').delete(id);
      const store = get('channels');
      const request = store.getAll();
      request.onsuccess = () => {
        for (const channel of unfileChannels(request.result, id)) store.put(channel, channel.id);
      };
    }),
    moveFollowedChannel: (id, folderId) => transaction(['channelFolders', 'channels'], 'readwrite', get => {
      const store = get('channels');
      const folder = folderId === null ? null : get('channelFolders').get(folderId);
      const request = store.get(id);
      request.onsuccess = () => {
        if (request.result) store.put({ ...request.result, folderId: folder?.result ? folderId : null }, id);
      };
    }),
    recordChannelChecks: (checks, at) => transaction(['channels', 'channelObs'], 'readwrite', get => {
      const channels = get('channels');
      const observations = get('channelObs');
      const time = Date.parse(at);
      for (const [id, stats] of checks) {
        const request = channels.get(id);
        request.onsuccess = () => {
          const channel = request.result;
          if (!channel) return;
          const checked = Date.parse(channel.lastCheckedAt);
          if (checked <= time && time - checked < observationInterval) return;
          channels.put({ ...channel, lastCheckedAt: at, unavailable: !stats }, id);
          if (stats) {
            const { subs, views, videoCount } = stats;
            const observation = { channelId: id, at, subs, views, videoCount };
            observations.put(observation, observationKey(observation));
          }
        };
      }
    }),
    pruneChannelObservations: (now = Date.now()) =>
      prune('channelObs', value => Date.parse(value.at) < now - observationRetention),
    mergeBackup: ({ experiments, settings, channels, channelFolders, channelObs, signals }) => {
      const records = [
        ['experiments', experiments, item => item.id],
        ['channelFolders', channelFolders, item => item.id],
        ['channelObs', channelObs, observationKey],
        ['signals', signals, item => JSON.stringify([item.source, item.date])]
      ].filter(([, items]) => items?.length);
      const names = new Set(['settings', ...records.map(([name]) => name)]);
      if (channels?.length) {
        names.add('channels');
        names.add('channelFolders');
      }
      return transaction([...names], 'readwrite', (get, fail) => {
        for (const [name, items, key] of records) {
          const store = get(name);
          for (const item of items) store.put(item, key(item));
        }
        if (channels?.length) {
          const store = get('channels');
          const keys = store.getAllKeys();
          keys.onsuccess = () => {
            try {
              assertChannelCapacity(keys.result, channels.map(channel => channel.id));
              const folderKeys = get('channelFolders').getAllKeys();
              folderKeys.onsuccess = () => {
                const known = new Set(folderKeys.result);
                for (const channel of channels) {
                  const folderId = known.has(channel.folderId) ? channel.folderId : null;
                  store.put({ ...channel, folderId }, channel.id);
                }
              };
            } catch (error) { fail(error); }
          };
        }
        if (Object.keys(settings).length) {
          const store = get('settings');
          const request = store.get('preferences');
          request.onsuccess = () => store.put({ ...request.result, ...settings }, 'preferences');
        }
      });
    }
  };
}
