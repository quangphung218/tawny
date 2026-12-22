/* File ghi âm lưu trong IndexedDB `tawny-audio`, store `clips`, khoá là audio.id
   (bản ghi dở lưu từng mẩu dưới khoá `pending-0`, `pending-1`…, thông tin để ghép ở `pending-meta`; bản cũ dùng một khoá `pending`). */
export const AudioDB = {
  db: null as IDBDatabase | null,
  open(): Promise<IDBDatabase> {
    return new Promise((res, rej) => {
      if (this.db) return res(this.db);
      if (!window.indexedDB) return rej(new Error('no-idb'));
      const r = indexedDB.open('tawny-audio', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('clips');
      // Kết nối bị đóng từ ngoài (Xoá toàn bộ ở bản desktop: session.clearStorageData đóng mọi kết nối, #93) thì bỏ handle,
      // lần gọi sau mở kết nối mới thay vì dùng handle đã đóng (InvalidStateError)
      r.onsuccess = () => { const db = r.result; db.onclose = () => { if (this.db === db) this.db = null; }; db.onversionchange = () => { db.close(); if (this.db === db) this.db = null; }; this.db = db; res(db); };
      r.onerror = () => rej(r.error);
    });
  },
  /** Đóng và bỏ handle đang giữ: lần gọi sau mở kết nối mới. Gọi trước khi tiến trình chính xoá kho lưu (events/click.ts wipeAll). */
  forget() { const db = this.db; this.db = null; if (db) { try { db.close(); } catch { /* đã đóng */ } } },
  /** Hết quota lúc commit thì Chromium chỉ phát abort, không phát error: nghe cả hai, không thì promise không bao giờ xong */
  async tx(mode: IDBTransactionMode, fn: (st: IDBObjectStore) => IDBRequest, retry = true, opts?: IDBTransactionOptions): Promise<any> {
    const db = await this.open();
    let t: IDBTransaction;
    // Handle đã đóng mà chưa nhận sự kiện close: mở lại một lần
    try { t = opts ? db.transaction('clips', mode, opts) : db.transaction('clips', mode); } catch (e) { if (retry && (e as DOMException)?.name === 'InvalidStateError') { if (this.db === db) this.db = null; return this.tx(mode, fn, false, opts); } throw e; }
    return new Promise((res, rej) => { const st = t.objectStore('clips'); const req = fn(st); t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  },
  put(id: string, blob: Blob) { return this.tx('readwrite', st => st.put(blob, id)); },
  /** Như put, xong khi dữ liệu đã xuống đĩa (mặc định của Chromium là xong khi hệ điều hành nhận, mất điện thì có thể mất) */
  putDurable(id: string, blob: Blob) { return this.tx('readwrite', st => st.put(blob, id), true, { durability: 'strict' }); },
  /** Ghi nhiều khoá trong một transaction: có đủ cả nhóm hoặc không có khoá nào, xong khi dữ liệu đã xuống đĩa */
  putAll(entries: [id: string, value: unknown][]) { return this.tx('readwrite', st => entries.map(([id, v]) => st.put(v, id))[entries.length - 1], true, { durability: 'strict' }); },
  /** Mọi khoá bắt đầu bằng `prefix` */
  keys(prefix: string): Promise<string[]> { return this.tx('readonly', st => st.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff'))); },
  get(id: string) { return this.tx('readonly', st => st.get(id)); },
  del(id: string) { return this.tx('readwrite', st => st.delete(id)); },
  /** Xoá mọi khoá bắt đầu bằng `prefix`. */
  delPrefix(prefix: string) { return this.tx('readwrite', st => st.delete(IDBKeyRange.bound(prefix, prefix + '￿'))); },
  clear() { return this.tx('readwrite', st => st.clear()); },
};
