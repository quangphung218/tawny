/* Ảnh trong ghi chú (#58) lưu ở IndexedDB `tawny-media`, store `items`, khoá là id ảnh. Kho riêng với file ghi âm
   (`tawny-audio`, data/audio-db.ts): "Xoá mọi file ghi âm" gọi AudioDB.clear() và không được xoá ảnh.
   Mỗi bản ghi giữ cả blob và thông tin: noteId là ghi chú đã thêm ảnh (ảnh có thể được ghi chú khác dùng chung sau khi
   Nhân bản), t là mốc giây của bản ghi với ảnh chụp màn hình. Ảnh bị xoá khi không ghi chú nào còn dùng (media/store.ts gcMedia). */
export interface MediaRecord { id: string; noteId: string; mime: string; size: number; createdAt: number; caption: string; t?: number; w?: number; h?: number; blob: Blob }

const STORE = 'items';
export const MediaDB = {
  db: null as IDBDatabase | null,
  open(): Promise<IDBDatabase> {
    return new Promise((res, rej) => {
      if (this.db) return res(this.db);
      if (!window.indexedDB) return rej(new Error('no-idb'));
      const r = indexedDB.open('tawny-media', 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
      // Kết nối bị đóng từ ngoài (Xoá toàn bộ ở bản desktop, #93): bỏ handle, lần sau mở lại như AudioDB
      r.onsuccess = () => { const db = r.result; db.onclose = () => { if (this.db === db) this.db = null; }; db.onversionchange = () => { db.close(); if (this.db === db) this.db = null; }; this.db = db; res(db); };
      r.onerror = () => rej(r.error);
    });
  },
  forget() { const db = this.db; this.db = null; if (db) { try { db.close(); } catch { /* đã đóng */ } } },
  async tx(mode: IDBTransactionMode, fn: (st: IDBObjectStore) => IDBRequest, retry = true): Promise<any> {
    const db = await this.open();
    let t: IDBTransaction;
    try { t = db.transaction(STORE, mode); } catch (e) { if (retry && (e as DOMException)?.name === 'InvalidStateError') { if (this.db === db) this.db = null; return this.tx(mode, fn, false); } throw e; }
    return new Promise((res, rej) => { const req = fn(t.objectStore(STORE)); t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); });
  },
  put(rec: MediaRecord) { return this.tx('readwrite', st => st.put(rec)); },
  get(id: string): Promise<MediaRecord | undefined> { return this.tx('readonly', st => st.get(id)); },
  all(): Promise<MediaRecord[]> { return this.tx('readonly', st => st.getAll()).then(r => r || []); },
  del(id: string) { return this.tx('readwrite', st => st.delete(id)); },
  clear() { return this.tx('readwrite', st => st.clear()); },
};
