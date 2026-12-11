/**
 * Значки событий — закрытый набор.
 *
 * Отдельно от рисунков (`components/calendar/EventIcon.tsx`) и без единого
 * импорта: список нужен и серверу — проверить, что пришло из формы, — и
 * клиенту. Набор закрытый по той же причине, что у мопса закрыты эмодзи:
 * значок, который можно вписать любым, однажды окажется «undefined».
 *
 * Новый значок — ключ сюда, рисунок в `EventIcon.tsx` и подпись
 * `calendar.icons.<ключ>` во всех четырёх каталогах.
 */
export const EVENT_ICONS = [
  'cinema',
  'gym',
  'climbing',
  'burger',
  'fries',
  'kebab',
  'pizza',
  'coffee',
  'music',
  'cake',
  'ball',
  'games',
  'study',
  'trip'
] as const;

export type EventIconKey = (typeof EVENT_ICONS)[number];

export const isEventIcon = (value: unknown): value is EventIconKey =>
  typeof value === 'string' && (EVENT_ICONS as readonly string[]).includes(value);
