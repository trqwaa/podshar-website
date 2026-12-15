/**
 * Жанры и типы кино — свой закрытый набор, а не слова провайдеров.
 *
 * IMDb пишет «Sci-Fi» и «Film-Noir», TMDB — номерами и склейками вроде
 * «Action & Adventure» у сериалов. В базе лежит ключ отсюда, подпись — в
 * каталогах (`cinema.genres.<ключ>`): так жанр одного и того же фильма из
 * двух выгрузок совпадает, и рекомендатель считает его одним признаком.
 *
 * Общий для браузера и сервера: импорт разбирает файл в браузере.
 */

export const GENRES = [
  'action',
  'adventure',
  'animation',
  'biography',
  'comedy',
  'crime',
  'documentary',
  'drama',
  'family',
  'fantasy',
  'history',
  'horror',
  'music',
  'musical',
  'mystery',
  'noir',
  'romance',
  'scifi',
  'sport',
  'thriller',
  'war',
  'western',
  'kids',
  'reality',
  'talk',
  'news',
  'soap',
  'gameshow'
] as const;
export type Genre = (typeof GENRES)[number];

const GENRE_SET = new Set<string>(GENRES);
export const isGenre = (value: string): value is Genre => GENRE_SET.has(value);

/** Жанры IMDb по-английски, как в его выгрузке: «Drama, Sci-Fi». */
const IMDB: Record<string, Genre> = {
  action: 'action',
  adventure: 'adventure',
  animation: 'animation',
  biography: 'biography',
  comedy: 'comedy',
  crime: 'crime',
  documentary: 'documentary',
  drama: 'drama',
  family: 'family',
  fantasy: 'fantasy',
  'film-noir': 'noir',
  'film noir': 'noir',
  history: 'history',
  horror: 'horror',
  music: 'music',
  musical: 'musical',
  mystery: 'mystery',
  romance: 'romance',
  'sci-fi': 'scifi',
  'science fiction': 'scifi',
  sport: 'sport',
  thriller: 'thriller',
  war: 'war',
  western: 'western',
  'reality-tv': 'reality',
  'talk-show': 'talk',
  news: 'news',
  'game-show': 'gameshow'
};

export function genresFromImdb(raw: string | undefined): Genre[] {
  if (!raw) return [];
  const out = new Set<Genre>();
  for (const part of raw.split(',')) {
    const genre = IMDB[part.trim().toLowerCase()];
    if (genre) out.add(genre);
  }
  return [...out];
}

/**
 * Номера жанров TMDB. У фильмов и сериалов списки разные; склейки сериалов
 * («Action & Adventure», «Sci-Fi & Fantasy») раскладываются на оба жанра,
 * «TV Movie» — это формат, а не жанр, и не значит ничего.
 */
const TMDB: Record<number, Genre[]> = {
  28: ['action'],
  12: ['adventure'],
  16: ['animation'],
  35: ['comedy'],
  80: ['crime'],
  99: ['documentary'],
  18: ['drama'],
  10751: ['family'],
  14: ['fantasy'],
  36: ['history'],
  27: ['horror'],
  10402: ['music'],
  9648: ['mystery'],
  10749: ['romance'],
  878: ['scifi'],
  10770: [],
  53: ['thriller'],
  10752: ['war'],
  37: ['western'],
  10759: ['action', 'adventure'],
  10762: ['kids'],
  10763: ['news'],
  10764: ['reality'],
  10765: ['scifi', 'fantasy'],
  10766: ['soap'],
  10767: ['talk'],
  10768: ['war']
};

export function genresFromTmdb(ids: number[]): Genre[] {
  const out = new Set<Genre>();
  for (const id of ids) for (const genre of TMDB[id] ?? []) out.add(genre);
  return [...out];
}

/** Формат, как его называют провайдеры. Жанр — отдельно. */
export const KINDS = ['movie', 'series', 'mini', 'short', 'tvmovie', 'special'] as const;
export type Kind = (typeof KINDS)[number];

export const isSeriesKind = (kind: string) => kind === 'series' || kind === 'mini';

/**
 * Тип для людей: то, как они сами делят кино. Аниме — это анимация с японским
 * оригиналом (у TMDB нет такого жанра); мультфильм — остальная анимация;
 * документалка — по жанру. Формат решает остальное.
 */
export const TYPES = ['movie', 'series', 'anime', 'cartoon', 'doc', 'short'] as const;
export type TitleType = (typeof TYPES)[number];

export function typeOf(title: {
  kind: string;
  genres: readonly string[];
  language?: string | null;
  countries?: readonly string[];
  originalTitle?: string | null;
}): TitleType {
  const animated = title.genres.includes('animation');
  if (animated && isJapanese(title)) return 'anime';
  if (animated) return 'cartoon';
  if (title.genres.includes('documentary')) return 'doc';
  if (title.kind === 'short') return 'short';
  if (isSeriesKind(title.kind)) return 'series';
  return 'movie';
}

/** Японское ли: язык оригинала, страна, а без TMDB — кана или иероглифы в оригинальном названии. */
function isJapanese(title: { language?: string | null; countries?: readonly string[]; originalTitle?: string | null }) {
  if (title.language === 'ja') return true;
  if (title.countries?.includes('JP') && !title.language) return true;
  return /[぀-ヿ]/.test(title.originalTitle ?? '');
}

/**
 * Формат из «Title Type» выгрузки IMDb. Новая выгрузка пишет «TV Mini Series»,
 * старая — `tvMiniSeries`; сравниваем без пробелов и регистра. Серии, игры,
 * клипы и подкасты — не тайтлы каталога: `null`, импорт их пропускает.
 */
export function kindFromImdb(raw: string | undefined): Kind | null {
  const v = (raw ?? '').toLowerCase().replace(/[^a-z]/g, '');
  switch (v) {
    case '':
    case 'movie':
    case 'feature':
    case 'video':
      return 'movie';
    case 'tvseries':
      return 'series';
    case 'tvminiseries':
      return 'mini';
    case 'tvmovie':
      return 'tvmovie';
    case 'short':
    case 'tvshort':
      return 'short';
    case 'tvspecial':
      return 'special';
    default:
      // tvEpisode, videoGame, musicVideo, podcastSeries, podcastEpisode
      return null;
  }
}

/** Ключ для сопоставления без TMDB: название без регистра, знаков и артиклей + год. */
export function matchKeyOf(title: string, year: number | null | undefined): string {
  const base = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/^(the|a|an) /, '')
    .trim();
  return `${base}|${year ?? ''}`;
}
