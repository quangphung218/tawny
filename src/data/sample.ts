import { dayOffsetISO, todayISO } from '../core/clock';
import { getLocale, type Locale } from '../i18n';
import { enSample } from '../i18n/en/sample-data';
import { viSample } from '../i18n/vi/sample-data';
import type { Folder, Note, Person, Template } from './types';

/** Một bộ dữ liệu mẫu theo ngôn ngữ (src/i18n/<locale>/sample-data.ts). Id giống nhau giữa các bộ. */
export interface SampleSet {
  people: Record<string, Person>;
  folders: Folder[];
  templates: Template[];
  /** Ghi chú mẫu, ngày tính theo hôm nay (giữ khoảng cách ngày của prototype, gốc hôm nay = 2026-10-02) */
  notes(today: string, dayOffsetISO: (n: number) => string): Note[];
}
const SETS: Record<Locale, SampleSet> = { en: enSample, vi: viSample };
export function sampleSet(l: Locale = getLocale()): SampleSet { return SETS[l] || enSample; }

/* Người trong dữ liệu mẫu, tra theo id (data/query personName, avatar). Bộ tên theo ngôn ngữ của dữ liệu mẫu đang nằm
   trong kho (settings.sampleLang; dữ liệu cũ không có trường này là bộ tiếng Việt), không theo ngôn ngữ giao diện:
   lời thoại mẫu đã lưu nhắc đúng các tên đó. main.ts thêm spk2/spk3 vào cùng object. */
export const PEOPLE: Record<string, Person> = { ...viSample.people };
export function usePeople(l: Locale) {
  for (const id of Object.keys(viSample.people)) delete PEOPLE[id];
  Object.assign(PEOPLE, sampleSet(l).people);
}

/* Bốn thư mục của dữ liệu mẫu (prototype), bản tiếng Việt: migration v4 tạo lại thư mục cho ghi chú cũ (dữ liệu cũ là bộ
   tiếng Việt), first-run chỉ đọc id. Id giống nhau ở mọi ngôn ngữ. Cài mới dùng sampleSet().folders. */
export const SAMPLE_FOLDERS: Folder[] = viSample.folders;
/** Mẫu có sẵn bản tiếng Việt (prototype), cho chỗ chỉ cần id; id giống mọi ngôn ngữ. Cài mới dùng builtinTemplates(). */
export const TEMPLATES: Template[] = viSample.templates;

/** Mẫu ghi chú có sẵn theo ngôn ngữ, bản sao để sửa được */
export function builtinTemplates(l: Locale = getLocale()): Template[] { return sampleSet(l).templates.map(t => ({ ...t, sections: [...t.sections] })); }

// Id của ghi chú mẫu không đổi theo ngày hay ngôn ngữ, nên lấy một lần từ makeNotes().
// Đặt ở đây thay vì screens/first-run để detect dùng được mà không tạo import vòng qua processing.
let sampleIds: Set<string> | null = null;
export function isSampleNote(id: string) { if (!sampleIds) sampleIds = new Set(makeNotes().map(n => n.id)); return sampleIds.has(id); }

/** Ghi chú mẫu theo ngôn ngữ (mặc định ngôn ngữ giao diện), ngày tính theo hôm nay. */
export function makeNotes(l: Locale = getLocale()): Note[] { return sampleSet(l).notes(todayISO(), dayOffsetISO); }
