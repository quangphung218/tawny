import { ipcMain } from 'electron';

/* Bộ chọn màn hình hay cửa sổ cho Chụp màn hình, Quay màn hình và phím ⌘⌥⇧S trên desktop (#125).
   Renderer (src/media/picker.ts) hỏi danh sách nguồn kèm ảnh thu nhỏ qua tawny:capture-sources, người dùng chọn một nguồn,
   renderer gửi id qua tawny:capture-choose rồi mới gọi getDisplayMedia. Hộp chọn bị huỷ thì renderer không gọi gì.
   setDisplayMediaRequestHandler (electron/main.ts) và phím chụp dùng nguồn đã chọn. Nguồn đã chọn được nhớ tới khi trạng thái
   ghi đổi (bắt đầu hay dừng ghi), nên trong một bản ghi phím chụp đúng màn hình/cửa sổ người dùng chọn lần trước. */

export type CaptureKind = 'screen' | 'window';
/** Một nguồn gửi cho renderer: thumb là data URL PNG */
export interface CaptureSourceInfo { id: string; name: string; kind: CaptureKind; thumb: string }
export type CaptureList = { ok: true; sources: CaptureSourceInfo[]; chosen: string | null } | { ok: false; error: 'permission' | 'capture' };

/** Phần của DesktopCapturerSource mà module này dùng */
export interface SourceLike { id: string; name: string; thumbnail: { toDataURL(): string } }

export const kindOf = (id: string): CaptureKind => (id.startsWith('window:') ? 'window' : 'screen');

/** Nguồn cho một lần chụp/quay chỉ có hình: nguồn đã chọn nếu còn trong danh sách, không thì màn hình đầu tiên (màn hình chính) */
export function pickVideo<T extends { id: string }>(sources: T[], chosen: string | null): T | undefined {
  if (chosen) { const s = sources.find(x => x.id === chosen); if (s) return s; }
  return sources.find(x => kindOf(x.id) === 'screen');
}

export interface CaptureChoice {
  /** Id đã chọn còn hiệu lực, hoặc null */
  get(): string | null;
  /** Lưu id vừa liệt kê; id lạ thì từ chối (false) và giữ lựa chọn cũ */
  choose(id: unknown): boolean;
  /** Ghi nhớ id của lần liệt kê gần nhất, chỉ những id này được chọn */
  listed(ids: string[]): void;
  /** Trạng thái ghi vừa báo: đổi cạnh (bắt đầu hay dừng) thì quên nguồn đã chọn */
  sync(recording: boolean): void;
}
export function createCaptureChoice(): CaptureChoice {
  let chosen: string | null = null; let recording = false; let known = new Set<string>();
  return {
    get: () => chosen,
    choose(id) {
      if (typeof id !== 'string' || !known.has(id)) return false;
      chosen = id; return true;
    },
    listed(ids) { known = new Set(ids); },
    sync(on) { if (on === recording) return; recording = on; chosen = null; },
  };
}

export interface CaptureDeps {
  isAppUrl(url: string): boolean;
  /** macOS: getMediaAccessStatus('screen'); nền khác 'granted' */
  screenAccess(): string;
  sources(): Promise<SourceLike[]>;
}
/** Danh sách nguồn cho hộp chọn. macOS bị từ chối quyền Ghi màn hình thì báo lỗi quyền (chưa hỏi thì để hệ điều hành hỏi). */
export async function listSources(d: Pick<CaptureDeps, 'screenAccess' | 'sources'>, choice: CaptureChoice): Promise<CaptureList> {
  const access = d.screenAccess();
  if (access === 'denied' || access === 'restricted') return { ok: false, error: 'permission' };
  try {
    const list = (await d.sources()).map(s => ({ id: s.id, name: s.name, kind: kindOf(s.id), thumb: s.thumbnail.toDataURL() }));
    choice.listed(list.map(s => s.id));
    if (!list.length) return { ok: false, error: 'capture' };
    return { ok: true, sources: list, chosen: choice.get() };
  } catch { return { ok: false, error: 'capture' }; }
}

/** Mở IPC cho hộp chọn. Chỉ trang của app được hỏi danh sách và chọn nguồn. */
export function setupCapturePicker(d: CaptureDeps, choice: CaptureChoice) {
  ipcMain.handle('tawny:capture-sources', async (e): Promise<CaptureList> => (d.isAppUrl(e.senderFrame?.url || '') ? listSources(d, choice) : { ok: false, error: 'capture' }));
  ipcMain.handle('tawny:capture-choose', (e, id: unknown) => (d.isAppUrl(e.senderFrame?.url || '') ? choice.choose(id) : false));
}

export interface DisplayMediaAnswer<S> { video?: S; audio?: 'loopback' }
/** Trả lời một yêu cầu getDisplayMedia của app. Có xin âm thanh: đường âm thanh của máy dự phòng (src/recording/capture.ts),
    giữ như bản 0.1: màn hình chính kèm loopback, không hỏi chọn nguồn. Chỉ hình (Chụp, Quay màn hình): nguồn đã chọn ở hộp chọn. */
export async function answerDisplayMedia<S extends { id: string }>(
  req: { audioRequested: boolean },
  sources: (types: CaptureKind[]) => Promise<S[]>,
  chosen: string | null,
): Promise<DisplayMediaAnswer<S>> {
  if (req.audioRequested) {
    const [screen] = await sources(['screen']);
    return screen ? { video: screen, audio: 'loopback' } : {};
  }
  const src = pickVideo(await sources(chosen && kindOf(chosen) === 'window' ? ['screen', 'window'] : ['screen']), chosen);
  return src ? { video: src } : {};
}
