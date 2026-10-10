/* File ghi âm lưu trong IndexedDB `cu-not-audio`, store `clips`, khoá là audio.id
   (bản ghi dở lưu từng mẩu dưới khoá `pending-0`, `pending-1`…; bản cũ dùng một khoá `pending`). */
export const AudioDB = {
  db: null as IDBDatabase | null,
  open(): Promise<IDBDatabase> {
    return new Promise((res, rej) => {
      if (this.db) return res(this.db);
      if (!window.indexedDB) return rej(new Error('no-idb'));
      const r = indexedDB.open('cu-not-audio', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('clips');
      r.onsuccess = () => { this.db = r.result; res(this.db); };
      r.onerror = () => rej(r.error);
    });
  },
  async tx(mode: IDBTransactionMode, fn: (st: IDBObjectStore) => IDBRequest): Promise<any> { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('clips', mode); const st = t.objectStore('clips'); const req = fn(st); t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); }); },
  put(id: string, blob: Blob) { return this.tx('readwrite', st => st.put(blob, id)); },
  get(id: string) { return this.tx('readonly', st => st.get(id)); },
  del(id: string) { return this.tx('readwrite', st => st.delete(id)); },
  /** Xoá mọi khoá bắt đầu bằng `prefix`. */
  delPrefix(prefix: string) { return this.tx('readwrite', st => st.delete(IDBKeyRange.bound(prefix, prefix + '￿'))); },
  clear() { return this.tx('readwrite', st => st.clear()); },
};
