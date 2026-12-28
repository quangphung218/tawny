import { completeAI, defaultDetect, defaultRecCfg, dropUntestedDefaultModel, ensurePrivacy, isCloud } from '../config/defaults';
import { defaultSource } from '../config/platform';
import { completeShortcut, DEFAULT_SHORTCUT, OLD_DEFAULT_SHORTCUT } from '../config/shortcut';
import { todayISO } from '../core/clock';
import { deleteKey, hasKey, keysInKeychain, setKey } from '../platform/secrets';
import { SAMPLE_FOLDERS } from './sample';
import { captionsOk, noteTrOk, termsOk, trOk } from './note-check';
import { normalizeTag } from './tag-name';
import type { AppState } from './types';

/* ---------- Phiên bản dữ liệu lưu ở localStorage ----------
   Mỗi migration nâng từ phiên bản `to - 1` lên `to`, chạy tuần tự. Dữ liệu không có schemaVersion là v0
   (prototype). Thêm phiên bản mới: tăng DATA_VERSION và thêm một mục vào cuối MIGRATIONS. */
export const DATA_VERSION = 15;

interface Migration { to: number; up(s: any): void }

/** Model các bản trước tự điền (danh sách viết sẵn của nhà cung cấp, defaultAI, ensurePrivacy, nút tắt Chỉ trên máy), migration v3 bỏ đi */
export const LEGACY_DEFAULT_MODELS = [
  'gpt-4o-transcribe', 'gpt-4o-mini-transcribe', 'whisper-1', 'nova-3', 'nova-2', 'chirp_2', 'latest_long',
  'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-4-5-20251001', 'gpt-4.1', 'gpt-4o-mini', 'gemini-2.5-pro', 'gemini-2.5-flash',
  'qwen2.5:7b', 'llama3.1:8b',
];

export const MIGRATIONS: Migration[] = [
  {
    // v0 → v1: gom các bước nâng cấp chắp vá của prototype lúc khởi động (theo đúng thứ tự cũ).
    to: 1,
    up(s) {
      const st = s.settings;
      if (!st.theme) st.theme = 'system';
      // recCfg: tạo nhóm ghi âm hoặc bổ sung trường mới, không ghi đè giá trị đã có
      if (!st.recording) st.recording = defaultRecCfg();
      else { const d = defaultRecCfg(); for (const k in d) if (!(k in st.recording)) st.recording[k] = d[k]; }
      // privCfg: tạo nhóm privacy, chuyển model đám mây về chạy trên máy
      ensurePrivacy(st);
      if (st.ai) completeAI(st.ai);
      // detectCfg: tạo nhóm tự phát hiện; danh sách đã Bỏ qua chỉ giữ trong ngày
      if (!st.detect) st.detect = defaultDetect();
      if (st.detect.dismissed && st.detect.dismissed.date !== todayISO()) st.detect.dismissed = { date: todayISO(), ids: [] };
      // autoV2: bật lại tự tóm tắt một lần cho dữ liệu cũ
      if (!st.autoV2) { st.autoEnhance = true; st.autoV2 = true; }
    },
  },
  {
    // v1 → v2: bản desktop chuyển API key ra khỏi localStorage, cất vào Keychain (platform/secrets.ts). Bản web giữ nguyên.
    to: 2,
    up(s) {
      const a = s.settings.ai;
      if (!a || !keysInKeychain()) return;
      if (!a.profiles) a.profiles = {};
      for (const id of Object.keys(a.profiles)) { const k = a.profiles[id] && a.profiles[id].key; if (k) setKey(a.profiles, id, k); else if (a.profiles[id]) delete a.profiles[id].key; }
      // stt.key, llm.key là bản sao key của nhà cung cấp đang dùng (nhà cung cấp chạy trên máy không cần key)
      for (const slot of ['stt', 'llm']) {
        const c = a[slot]; if (!c || !c.key) continue;
        if (isCloud(slot, c.provider) && !hasKey(a.profiles, c.provider)) setKey(a.profiles, c.provider, c.key);
        c.key = '';
      }
    },
  },
  {
    // v2 → v3: kết nối thật, không còn model mặc định. Bỏ trạng thái mô phỏng, model chưa từng kết nối thật,
    // bỏ hẳn google-stt (đã bỏ) cùng key của nó.
    to: 3,
    up(s) {
      const a = s.settings.ai;
      if (!a) return;
      completeAI(a);
      deleteKey(a.profiles, 'google-stt');
      dropUntestedDefaultModel(a, LEGACY_DEFAULT_MODELS);
    },
  },
  {
    // v3 → v4: thư mục do người dùng tự quản (state.folders) thay cho bốn thư mục cố định của prototype.
    // Thư mục cố định cũ chỉ được tạo lại khi còn ghi chú đang gắn vào nó (giữ nguyên gán); ghi chú trỏ tới id lạ về không thư mục.
    to: 4,
    up(s) {
      if (!Array.isArray(s.folders)) s.folders = [];
      const notes = Array.isArray(s.notes) ? s.notes : [];
      const have = new Set(s.folders.map(f => f.id));
      const used = new Set(notes.map(n => n.folder).filter(Boolean));
      for (const f of SAMPLE_FOLDERS) if (used.has(f.id) && !have.has(f.id)) { s.folders.push({ ...f }); have.add(f.id); }
      for (const n of notes) if (!n.folder || !have.has(n.folder)) n.folder = '';
    },
  },
  {
    // v4 → v5: nhãn chuẩn hoá (data/tags.ts: chữ thường, không trùng, không rỗng, tối đa 20 ký tự) và gợi ý thư mục
    // (note.folderSuggest); gợi ý trỏ tới thư mục đã xoá thì bỏ.
    to: 5,
    up(s) {
      const notes = Array.isArray(s.notes) ? s.notes : [];
      const have = new Set((Array.isArray(s.folders) ? s.folders : []).map(f => f.id));
      for (const n of notes) {
        const tags = Array.isArray(n.tags) ? n.tags : [];
        n.tags = [...new Set(tags.filter(t => typeof t === 'string').map(normalizeTag).filter(Boolean))];
        const fs = n.folderSuggest;
        if (fs && fs.folderId && !have.has(fs.folderId)) delete n.folderSuggest;
      }
    },
  },
  {
    // v5 → v6: tự dừng khi im lặng 10 phút là mặc định cũ (v1 đã điền vào máy cũ); P13 theo Granola dùng 15 phút.
    // Chuyển 10 sang 15 một lần; mức khác người dùng đã chọn (Tắt, 5, 15, 30) giữ nguyên.
    to: 6,
    up(s) {
      const r = s.settings && s.settings.recording;
      if (r && r.silenceMin === 10) r.silenceMin = 15;
    },
  },
  {
    // v6 → v7: phím tắt toàn cục (settings.shortcut {enabled, accelerator}); dữ liệu cũ thiếu thì về mặc định, trường hỏng sửa từng trường
    to: 7,
    up(s) { if (s.settings) s.settings.shortcut = completeShortcut(s.settings.shortcut); },
  },
  {
    // v7 → v8 (#92): trước bỏ chọn model Ollama chạy ở ollama.com khi bật Chỉ trên máy. #275 bỏ công tắc đó:
    // không bỏ chọn model nào nữa, giữ số phiên bản để dữ liệu v7 vẫn lên v8.
    to: 8,
    up() { /* không đổi gì */ },
  },
  {
    // v8 → v9 (#83): mặc định cũ ⌘⇧R trùng phím tải lại trang của trình duyệt. Máy còn mặc định cũ thì đổi sang ⌘⌥⇧R,
    // giữ bật/tắt như cũ; phím người dùng tự đặt giữ nguyên.
    to: 9,
    up(s) {
      const sc = s.settings && s.settings.shortcut;
      if (sc && sc.accelerator === OLD_DEFAULT_SHORTCUT) sc.accelerator = DEFAULT_SHORTCUT;
    },
  },
  {
    // v9 → v10 (#155): bỏ settings.integrations của prototype ({ slack, notion, email }). Không màn nào kết nối thật;
    // hai handler giả (share-send, integration) báo "Đã gửi" mà không gửi gì đã bị xoá cùng lúc.
    to: 10,
    up(s) { if (s.settings) delete s.settings.integrations; },
  },
  {
    // v10 → v11 (#159): mẫu tự áp dụng (template.match: từ khoá trong tiêu đề, template.folder) và mẫu đã nhớ cho cuộc họp lặp
    // (settings.tplRecurring). Mẫu không có luật thì không thêm trường; trường hỏng bỏ; luật trỏ tới thư mục hay mẫu không còn thì bỏ.
    to: 11,
    up(s) {
      const folders = new Set((Array.isArray(s.folders) ? s.folders : []).map(f => f && f.id));
      const tpls = Array.isArray(s.templates) ? s.templates : [];
      for (const tp of tpls) {
        if (!tp || typeof tp !== 'object') continue;
        if (Array.isArray(tp.match)) tp.match = tp.match.filter(k => typeof k === 'string' && k.trim()); else delete tp.match;
        if (tp.folder !== undefined && (typeof tp.folder !== 'string' || !folders.has(tp.folder))) delete tp.folder;
      }
      if (!s.settings) return;
      const ids = new Set(tpls.map(tp => tp && tp.id));
      const mem = s.settings.tplRecurring;
      const out: Record<string, string> = {};
      if (mem && typeof mem === 'object' && !Array.isArray(mem)) for (const k of Object.keys(mem)) if (typeof mem[k] === 'string' && ids.has(mem[k])) out[k] = mem[k];
      s.settings.tplRecurring = out;
    },
  },
  {
    // v11 → v12 (#275): bỏ công tắc Chỉ trên máy. Xoá privacy.localOnly và privacy.blockedModel (model đã bỏ chọn khi bật công tắc);
    // model người dùng chọn giữ nguyên, kể cả model đám mây, model Ollama chạy ở ollama.com và CLI agent.
    to: 12,
    up(s) {
      const p = s.settings && s.settings.privacy;
      if (p && typeof p === 'object') { delete p.localOnly; delete p.blockedModel; }
    },
  },
  {
    // v12 → v13 (#284): mặc định cũ Chỉ micro làm mất giọng người khác khi đeo tai nghe. Bản desktop đổi sang Micro và âm thanh
    // máy một lần. Hộp kiểm tra chọn sẵn mặc định cũ, nên lastOk.source = 'mic' không cho biết người dùng đã tự chọn: vẫn đổi, và hộp
    // kiểm tra hiện lại vì nguồn khác lần trước (needCheck). Đổi lại Chỉ micro sau đó thì giữ. Web, Linux không đổi.
    to: 13,
    up(s) {
      const r = s.settings && s.settings.recording;
      if (r && r.source === 'mic') r.source = defaultSource();
    },
  },
  {
    // v13 → v14 (#288): bốn dòng tự phát hiện thành một công tắc và lựa chọn theo app. muted → Không ghi, bỏ phần đoán trong ngoặc
    // của tên trình duyệt ("Google Chrome (có thể là Google Meet)"); tắt nhắc theo lịch → Không ghi với cuộc họp trong lịch;
    // apps: false → tắt công tắc. popup: false giữ nguyên, giờ nghĩa là hỏi bằng thông báo macOS.
    to: 14,
    up(s) {
      const d = s.settings && s.settings.detect;
      if (!d || typeof d !== 'object') return;
      const choices: Record<string, 'always' | 'never'> = {};
      for (const [k, v] of Object.entries(d.choices || {})) if (v === 'always' || v === 'never') choices[k] = v;
      for (const app of Array.isArray(d.muted) ? d.muted : []) {
        const name = typeof app === 'string' ? app.replace(/\s*\(.*\)$/, '').trim() : '';
        if (name) choices[name] = 'never';
      }
      if (d.calendar === false) choices.calendar = 'never';
      if (typeof d.on !== 'boolean') d.on = d.apps !== false;
      d.choices = choices;
      delete d.muted; delete d.calendar; delete d.apps;
    },
  },
  {
    // v14 → v15 (#287): bản dịch của lời thoại nằm ở phần tử thứ 6 của dòng, cùng n.tr, n.captions, n.terms. Dữ liệu cũ không có gì để đổi;
    // tăng phiên bản để app cũ báo file sao lưu mới hơn, thay vì coi dòng 6 phần tử là file hỏng. Trường sai dạng thì bỏ, chữ gốc giữ nguyên.
    to: 15,
    up(s) {
      for (const n of Array.isArray(s.notes) ? s.notes : []) {
        if (!n || typeof n !== 'object') continue;
        for (const l of Array.isArray(n.transcript) ? n.transcript : []) if (Array.isArray(l) && l.length > 5 && !trOk(l[5])) l.length = 5;
        if (n.tr !== undefined && !noteTrOk(n.tr)) delete n.tr;
        if (n.captions !== undefined && !captionsOk(n.captions)) delete n.captions;
        if (n.terms !== undefined && !termsOk(n.terms)) delete n.terms;
      }
    },
  },
];

/** Nâng dữ liệu lên DATA_VERSION (sửa trực tiếp và trả lại chính object đó). Dữ liệu từ phiên bản mới hơn giữ nguyên. */
export function migrate(s: any): AppState {
  let v = typeof s.schemaVersion === 'number' ? s.schemaVersion : 0;
  // Ghi chú trong thùng rác (#316) nâng cùng ghi chú khác: khôi phục sau nhiều phiên bản vẫn đúng dạng
  const { notes, trash } = s; const both = Array.isArray(notes) && Array.isArray(trash) && trash.length > 0;
  if (both) s.notes = [...notes, ...trash];
  for (const m of MIGRATIONS) {
    if (m.to <= v) continue;
    m.up(s); v = m.to;
  }
  if (both) s.notes = notes;
  s.schemaVersion = v;
  return s;
}
