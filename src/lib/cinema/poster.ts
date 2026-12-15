/**
 * Адрес постера на нашем сайте. Ширины — те, что TMDB режет сам; другие он
 * не отдаёт, а наш маршрут их и не пропускает.
 */

export const POSTER_SIZES = ['w92', 'w154', 'w185', 'w342', 'w500', 'w780', 'w1280'] as const;
export type PosterSize = (typeof POSTER_SIZES)[number];

/** Имя файла у TMDB: буквы, цифры, без папок и точек сверх расширения. */
export const POSTER_FILE = /^[A-Za-z0-9_-]{8,64}\.(jpg|png)$/;

/** `/abc.jpg` из базы → `/api/cinema/poster/w342/abc.jpg`. Кривой путь — `null`, и карточка рисует обложку сама. */
export function posterUrl(path: string | null | undefined, size: PosterSize = 'w342'): string | null {
  const file = path?.replace(/^\//, '') ?? '';
  return POSTER_FILE.test(file) ? `/api/cinema/poster/${size}/${file}` : null;
}
