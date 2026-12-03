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
      // Kết nối bị đóng từ ngoài (Xoá toàn bộ ở bản desktop: session.clearStorageData đóng mọi kết nối, #93) thì bỏ handle,
      // lần gọi sau mở kết nối mới thay vì dùng handle đã đóng (InvalidStateError)
      r.onsuccess = () => { const db = r.result; db.onclose = () => { if (this.db === db) this.db = null; }; db.onversionchange = () => { db.close(); if (this.db === db) this.db = null; }; this.db = db; res(db); };
      r.onerror = () => rej(r.error);
    });
  },
  /** Đóng và bỏ handle đang giữ: lần gọi sau mở kết nối mới. Gọi trước khi tiến trình chính xoá kho lưu (events/click.ts wipeAll). */
  forget() { const db = this.db; this.db = null; if (db) { try { db.close(); } catch { /* đã đóng */ } } },
  async tx(mode: IDBTransactionMode, fn: (st: IDBObjectStore) => IDBRequest, retry = true): Promise<any> {
    const db = await this.open();
    let t: IDBTransaction;
    // Handle đã đóng mà chưa nhận sự kiện close: mở lại một lần
    try { t = db.transaction('clips', mode); } catch (e) { if (retry && (e as DOMException)?.name === 'InvalidStateError') { if (this.db === db) this.db = null; return this.tx(mode, fn, false); } throw e; }
    return new Promise((res, rej) => { const st = t.objectStore('clips'); const req = fn(st); t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); });
  },
  put(id: string, blob: Blob) { return this.tx('readwrite', st => st.put(blob, id)); },
  get(id: string) { return this.tx('readonly', st => st.get(id)); },
  del(id: string) { return this.tx('readwrite', st => st.delete(id)); },
  /** Xoá mọi khoá bắt đầu bằng `prefix`. */
  delPrefix(prefix: string) { return this.tx('readwrite', st => st.delete(IDBKeyRange.bound(prefix, prefix + '￿'))); },
  clear() { return this.tx('readwrite', st => st.clear()); },
};
