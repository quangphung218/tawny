/** Kho file ghi âm trong bộ nhớ, cùng giao diện với AudioDB (jsdom không có IndexedDB). Dùng trong vi.mock:
    vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(db) })) */
export function fakeAudioDB(db: Map<string, any>) {
  const keys = (prefix: string) => [...db.keys()].filter(k => k.startsWith(prefix));
  return {
    put: async (id: string, b: Blob) => { db.set(id, b); },
    putDurable: async (id: string, b: Blob) => { db.set(id, b); },
    putAll: async (entries: [string, unknown][]) => { for (const [id, v] of entries) db.set(id, v); },
    keys: async (prefix: string) => keys(prefix),
    get: async (id: string) => db.get(id),
    del: async (id: string) => { db.delete(id); },
    delPrefix: async (prefix: string) => { keys(prefix).forEach(k => db.delete(k)); },
    clear: async () => { db.clear(); },
  };
}
