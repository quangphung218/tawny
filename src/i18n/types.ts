import type { en } from './en';

/** Từ điển nguồn (tiếng Anh): mỗi vùng một object key → chuỗi */
export type Dict = typeof en;
export type Area = keyof Dict;
/** Key đầy đủ `<vùng>.<key>`, ví dụ `settings.nav.account` */
export type Key = { [A in Area]: `${A}.${keyof Dict[A] & string}` }[Area];
/** Hình của một vùng ở ngôn ngữ khác: đúng các key của bản tiếng Anh, giá trị là chuỗi */
export type AreaShape<A extends Area> = { [K in keyof Dict[A]]: string };
export type Locale = 'en' | 'vi';
