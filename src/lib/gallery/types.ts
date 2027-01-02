/**
 * Галерея: что знают о фото и сервер, и браузер. Без импортов — берут обе стороны.
 */

/** Откуда пришло фото. Камера — Podshar cam, её маршрут появится вместе с ней. */
export const SOURCES = ['site', 'telegram', 'camera'] as const;
export type PhotoSource = (typeof SOURCES)[number];

export type PhotoPerson = { name: string; handle: string; avatarPreset: string | null };

export type Photo = {
  id: string;
  /** Маленькая — в сетку, большая — на весь экран. Обе через наш маршрут. */
  small: string;
  large: string;
  w: number;
  h: number;
  /** Картинка в 16 точек прямо в разметке: пока едет настоящая, место не пустое. */
  tiny: string | null;
  caption: string | null;
  /** Когда снято, мс: по нему порядок и «дальше». */
  at: number;
  /** «январь 2027» и «2 января, 14:33» — строками с сервера, чтобы не разойтись при гидратации. */
  month: string;
  when: string;
  who: PhotoPerson | null;
  /** Подпись и удаление — только у своих. */
  mine: boolean;
  source: PhotoSource;
  folder: string | null;
  /** Что ответил ИИ — у фото домашки с камеры. Пока всегда пусто. */
  answer: string | null;
};

export type Folder = { id: string; label: string; count: number; cover: string | null };

export type PhotoPage = { photos: Photo[]; more: boolean };

/** Самая длинная сторона, которую храним: тетрадь ещё читается, айфон не давится. */
export const MAX_SIDE = 2560;
/** Тело запроса на Vercel — не больше 4,5 МБ. Оставляем запас на обёртку формы. */
export const MAX_UPLOAD = 4.2 * 1024 * 1024;
export const FOLDER_MAX = 40;
export const CAPTION_MAX = 300;
/** Сколько фото за раз: перенести, удалить. */
export const BATCH_MAX = 200;

/** Ответ любой записи: либо всё хорошо, либо ключ ошибки из `gallery.errors`. */
export type GalleryResult = { ok?: true; error?: string; id?: string };
