/* Khai báo tối thiểu cho js-yaml (repo không có @types/js-yaml): chỉ phần electron/mac-update.ts dùng để đọc latest-mac.yml
   đã ký. js-yaml là dependency (package.json), electron-updater cũng dùng nó. */
declare module 'js-yaml' {
  export interface Schema { readonly __schema: unique symbol }
  export const JSON_SCHEMA: Schema;
  export function load(text: string, options?: { schema?: Schema; filename?: string }): unknown;
  const yaml: { load: typeof load; JSON_SCHEMA: Schema };
  export default yaml;
}
