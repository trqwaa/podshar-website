import { posterUrl, type PosterSize } from '@/lib/cinema/poster';

/**
 * Постер тайтла — один на весь раздел: профиль, поиск, критик, афиша, окна.
 * Без `'use client'`: его рисуют и серверный профиль, и клиентские окна.
 *
 * Картинка — через наш `/api/cinema/poster` (`posterUrl`), ширина — из набора
 * TMDB. Постера нет (TMDB ещё не дотянут или не нашёл) — обложка из названия:
 * «The Dark Knight» должен читаться и без картинки, одна буква — нет.
 *
 * Размер — классами `className` (высота и ширина), а `width` — какую
 * картинку брать у TMDB: вдвое шире места на экране, ради ретины.
 */
export function Poster({
  path,
  name,
  year,
  width = 'w185',
  className,
  text = 'text-[0.625rem]',
  eager = false
}: {
  path: string | null | undefined;
  name: string;
  year?: number | null;
  width?: PosterSize;
  /** Размеры и рамка: `h-40 w-[6.7rem] …`. */
  className: string;
  /** Размер букв обложки без постера. */
  text?: string;
  eager?: boolean;
}) {
  const src = posterUrl(path, width);
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" className={`shrink-0 rounded-[6px] bg-sunk object-cover ${className}`} />
    );
  }
  return (
    <span aria-hidden="true" className={`flex shrink-0 flex-col justify-between overflow-hidden rounded-[6px] bg-ink p-1.5 text-surface ${className}`}>
      <span className={`line-clamp-4 break-words font-bold lowercase leading-[1.05] ${text}`}>{name}</span>
      <span className="flex items-center justify-between text-[0.5rem] text-surface/60">
        {year ?? ''}
        <span className="h-1 w-1 rounded-full bg-reactor" />
      </span>
    </span>
  );
}
