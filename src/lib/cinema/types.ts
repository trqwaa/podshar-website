/**
 * Что кино отдаёт браузеру: карточка ленты, строка списка, профиль. Только
 * типы — их читают и сервер, и клиентские компоненты.
 */

import type { TitleType } from './genres';
import type { TasteStats } from './taste';
import type { Locale } from '@/i18n/routing';

/** Причина «почему тебе это», уже с именами — браузер только подставляет слова. */
export type CardReason =
  | { kind: 'friend'; name: string; rating: number | null; want: boolean }
  | { kind: 'anchor'; title: string }
  | { kind: 'audience'; title: string }
  | { kind: 'person'; role: 'director' | 'writer' | 'cast'; name: string }
  | { kind: 'genre'; genre: string }
  | { kind: 'keyword'; word: string }
  | { kind: 'country'; code: string }
  | { kind: 'language'; code: string }
  | { kind: 'decade'; decade: number }
  | { kind: 'type'; type: string }
  | { kind: 'quality'; rating: number; votes: number; source: 'imdb' | 'tmdb' }
  | { kind: 'explore'; genre: string }
  | { kind: 'start' };

export type Card = {
  id: string;
  name: string;
  original: string | null;
  year: number | null;
  type: TitleType;
  kind: string;
  genres: string[];
  directors: string[];
  cast: string[];
  overview: string | null;
  runtime: number | null;
  seasons: number | null;
  poster: string | null;
  backdrop: string | null;
  /** Ключи трейлеров на YouTube, лучший первым. */
  trailers: string[];
  imdb: { rating: number; votes: number } | null;
  tmdb: number | null;
  /** Рейт подшара: среднее по тем из троих, кто оценил. */
  podshar: { avg: number | null; votes: { name: string; rating: number }[] };
  reasons: CardReason[];
  explore: boolean;
};

export type TitleLine = {
  id: string;
  name: string;
  year: number | null;
  type: TitleType;
  poster: string | null;
  rating: number | null;
  podshar: number | null;
  /** Сколько сезонов человек оценил: общая оценка — их среднее. */
  seasons: number;
};

export type ProfileView = {
  member: { id: string; handle: string; name: string };
  mine: boolean;
  /** На каком языке названия у того, кто смотрит (настройка «названия по-английски»). */
  names: Locale;
  titleLang: 'site' | 'en';
  stats: TasteStats;
  favourites: { movie: TitleLine | null; series: TitleLine | null };
  best: TitleLine[];
  recent: TitleLine[];
  want: TitleLine[];
  liked: TitleLine[];
  /** Для выбора любимого: оценённое этим человеком, лучшее сверху. */
  choices: { movie: TitleLine[]; series: TitleLine[] };
  /** Совпадение вкусов — с именами. */
  agreement: { userId: string; name: string; percent: number | null; common: number }[];
};

export type ImportHistory = { source: string; rows: number; saved: number; at: string; finished: boolean }[];

/**
 * Что знает окно оценки о тайтле: его открывают откуда угодно по одному id,
 * а оно само спрашивает, что у человека уже стоит.
 */
export type RateState = {
  id: string;
  name: string;
  year: number | null;
  type: TitleType;
  poster: string | null;
  /** Не сериал — `null`; сериал, про который TMDB не сказал число сезонов, — `0`. */
  seasons: number | null;
  rating: number | null;
  watched: boolean;
  want: boolean;
  /** Оценки сезонов: номер → оценка. Общая у сериала — их среднее. */
  seasonRatings: Record<number, number>;
};

/**
 * Строка поиска «найти и оценить». Из каталога — с `id`; из TMDB — с `tmdb`
 * (`m123` / `t456`), тайтл заводится, только когда по нему нажали.
 */
export type FoundLine = {
  id: string | null;
  tmdb: string | null;
  name: string;
  original: string | null;
  year: number | null;
  series: boolean;
  poster: string | null;
  rating: number | null;
  watched: boolean;
  want: boolean;
  podshar: number | null;
};

/** Сеанс в афише — с кинотеатром: один фильм идёт в нескольких. */
export type AfishaShow = {
  cinema: string;
  cinemaName: string;
  /** Сеть: Arena или blue Cinema — на экране blue одна, а зал — подписью у времени. */
  chain: 'arena' | 'blue';
  /** Ключ фильма у кинотеатра — по нему календарь находит сеанс в снимке. */
  film: string;
  at: string;
  until: string | null;
  screen: string;
  lang: string;
  original: boolean;
  extra: string | null;
  url: string;
};

/** Почему фильм в афише интересен троим — слова в каталогах. */
export type AfishaReason =
  | { kind: 'mineWant' }
  | { kind: 'want'; names: string[] }
  | { kind: 'podshar'; avg: number }
  | { kind: 'rating'; rating: number }
  | { kind: 'new' }
  | { kind: 'soon'; day: string }
  /** По вкусу: жанры фильма у человека (или у троих) выше их средней. */
  | { kind: 'taste' }
  | { kind: 'tasteUs' };

export type AfishaLine = {
  key: string;
  title: string;
  original: string | null;
  minutes: number | null;
  poster: string | null;
  /** В каталоге кино — тогда «оценить» и «хочу» сразу по id. */
  id: string | null;
  tmdb: string | null;
  mine: { want: boolean; rating: number | null };
  reasons: AfishaReason[];
  genres: string[];
  /**
   * «Рекомендуемое»: `forMe` — твой вкус по жанрам и твоё «хочу» (своё
   * уже оценённое — ниже: в кино на то, что видел, не идут); `forUs` — вкус
   * троих, кто хочет глянуть, рейт подшара. Плюс у обоих — рейтинг TMDB и
   * свежая премьера. Больше нуля — «рекомендуемое».
   */
  forMe: number;
  forUs: number;
  shows: AfishaShow[];
};

export type AfishaView = { films: AfishaLine[]; cinemas: { id: string; name: string; site: string; chain: 'arena' | 'blue' }[]; fetchedAt: string | null; stale: boolean };

/**
 * Всё про тайтл для окна фильма: открывается по id каталога или по TMDB
 * (фильм из афиши, которого в каталоге нет, — тогда TMDB спрашивается по
 * нажатию и в каталог ничего не пишется).
 */
export type TitleInfo = {
  id: string | null;
  tmdb: string | null;
  name: string;
  original: string | null;
  year: number | null;
  type: TitleType;
  series: boolean;
  genres: string[];
  runtime: number | null;
  seasons: number | null;
  directors: string[];
  writers: string[];
  cast: string[];
  countries: string[];
  overview: string | null;
  poster: string | null;
  backdrop: string | null;
  trailer: string | null;
  imdbId: string | null;
  imdb: { rating: number; votes: number } | null;
  tmdbRating: number | null;
  podshar: { avg: number | null; votes: { name: string; rating: number }[] };
  /** Кто из двух других хочет глянуть. */
  wants: string[];
  mine: { rating: number | null; watched: boolean; want: boolean };
};
