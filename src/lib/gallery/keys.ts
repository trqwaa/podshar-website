import { SOURCES, type PhotoSource } from './types';

/**
 * Имя файла в хранилище: `gallery/<откуда>/<год-месяц>/<uuid>.webp`, маленькая
 * рядом с хвостом `-s`. Откуда пришло фото, написано прямо в имени: оно не
 * меняется никогда, и отдельной колонки под это не нужно.
 *
 * Наружу имя уходит без `gallery/`, и маршрут пускает только такие: иначе он
 * раздавал бы из хранилища что угодно.
 */
const FILE = new RegExp(`^(${SOURCES.join('|')})/\\d{4}-\\d{2}/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:-s)?\\.webp$`);

export const isPhotoFile = (path: string) => FILE.test(path);
export const keyOfFile = (path: string) => `gallery/${path}`;
export const smallKey = (key: string) => key.replace(/\.webp$/, '-s.webp');
export const urlOf = (key: string) => `/api/gallery/file/${key.replace(/^gallery\//, '')}`;
export const sourceOf = (key: string): PhotoSource => SOURCES.find((s) => key.startsWith(`gallery/${s}/`)) ?? 'site';
