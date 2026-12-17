/**
 * Выгрузки IMDb и Letterboxd → строки импорта.
 *
 * Разбирается в браузере: файл на пару тысяч строк не едет на сервер целиком,
 * а уходит пачками уже разобранным (`Import.tsx`). Тот же разбор читает стенд
 * рекомендаций (`scripts/cinema-bench.ts`) — поэтому здесь ни React, ни базы.
 *
 * Колонки — по заголовкам, а не по позициям: IMDb уже раз переставлял их и
 * переименовывал типы («tvMiniSeries» → «TV Mini Series»), Letterboxd кладёт
 * в разные файлы разный набор. Шкала одна, 1–10: звёзды Letterboxd 0.5–5 — ×2.
 */

import { parseCsv } from '@/lib/gym/csv';

import { genresFromImdb, kindFromImdb, matchKeyOf, type Genre, type Kind } from './genres';

/** Откуда импорт. Новые площадки (17 декабря 2026) разбирает `parse-more.ts`. */
export const IMPORT_SOURCES = ['imdb', 'letterboxd', 'kinopoisk', 'shikimori', 'mal', 'trakt'] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];

export type ImportRow = {
  imdbId?: string;
  letterboxdUri?: string;
  /** Номер TMDB, если площадка его знает (Trakt): `m123` — фильм, `t456` — сериал. */
  tmdb?: string;
  title: string;
  originalTitle?: string;
  year?: number;
  kind: Kind;
  /** 1–10. */
  rating?: number;
  /** `ГГГГ-ММ-ДД`: когда оценил или посмотрел. */
  ratedAt?: string;
  watched: boolean;
  want: boolean;
  /** Сердечко Letterboxd. */
  liked?: boolean;
  genres?: Genre[];
  directors?: string[];
  runtime?: number;
  imdbRating?: number;
  imdbVotes?: number;
};

export type Parsed = {
  source: ImportSource;
  rows: ImportRow[];
  /** Что не стало тайтлами: серии сериалов, игры, клипы, строки без названия. */
  skipped: number;
  /** Сколько из строк — с оценкой, просмотром, в «хочу глянуть». */
  counts: { rated: number; watched: number; want: number };
};

const header = (row: string[]) => row.map((cell) => cell.trim().toLowerCase());

function col(head: string[], ...names: (string | RegExp)[]): number {
  for (const name of names) {
    const i = head.findIndex((h) => (typeof name === 'string' ? h === name : name.test(h)));
    if (i >= 0) return i;
  }
  return -1;
}

const cell = (row: string[], i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');

function int(raw: string): number | undefined {
  const n = Number(raw.replace(/[\s,]/g, ''));
  return Number.isFinite(n) && raw.trim() !== '' ? Math.round(n) : undefined;
}

function float(raw: string): number | undefined {
  const n = Number(raw.replace(',', '.'));
  return Number.isFinite(n) && raw.trim() !== '' ? n : undefined;
}

/** «2024-05-01», «2024-05-01T…», «01/05/2024» → «2024-05-01». */
function day(raw: string): string | undefined {
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const eu = raw.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (eu) return `${eu[3]}-${eu[2].padStart(2, '0')}-${eu[1].padStart(2, '0')}`;
  return undefined;
}

const tally = (rows: ImportRow[]) => ({
  rated: rows.filter((r) => r.rating !== undefined).length,
  watched: rows.filter((r) => r.watched).length,
  want: rows.filter((r) => r.want && !r.watched).length
});

/** Похоже ли на выгрузку IMDb: «Const» с номером tt в каждой строке. */
export function looksLikeImdb(text: string): boolean {
  const first = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0].toLowerCase();
  return /(^|,)"?const"?(,|$)/.test(first);
}

/**
 * IMDb: «Your Ratings → Export» или список «Watchlist → Export».
 *
 * В оценках есть «Your Rating»; у списка его нет — тогда это «хочу глянуть».
 * Серии сериалов (tvEpisode) пропускаются: каталог — фильмы и сериалы целиком.
 */
export function parseImdb(text: string): Parsed {
  const [first, ...body] = parseCsv(text);
  const head = header(first ?? []);
  const at = {
    id: col(head, 'const'),
    position: col(head, 'position'),
    rating: col(head, 'your rating'),
    rated: col(head, 'date rated', 'created', /date added/),
    title: col(head, 'title'),
    original: col(head, 'original title'),
    type: col(head, 'title type'),
    imdb: col(head, 'imdb rating'),
    runtime: col(head, /^runtime/),
    year: col(head, 'year'),
    genres: col(head, 'genres'),
    votes: col(head, 'num votes', 'num. votes'),
    released: col(head, 'release date'),
    directors: col(head, 'directors')
  };
  if (at.id < 0 || at.title < 0) return { source: 'imdb', rows: [], skipped: body.length, counts: tally([]) };

  // Список (Watchlist и любой свой) — с «Position»; у оценок её нет. Новая
  // выгрузка списка несёт и «Your Rating», пустую у непросмотренного: строка
  // с оценкой — просмотрено, без неё — «хочу глянуть».
  const list = at.position >= 0 || at.rating < 0;
  const rows: ImportRow[] = [];
  let skipped = 0;
  for (const row of body) {
    const imdbId = cell(row, at.id).match(/^tt\d{5,10}$/)?.[0];
    const title = cell(row, at.title);
    const kind = kindFromImdb(cell(row, at.type));
    if (!imdbId || !title || !kind) {
      skipped += 1;
      continue;
    }
    const raw = int(cell(row, at.rating));
    const rating = raw && raw >= 1 && raw <= 10 ? raw : undefined;
    const year = int(cell(row, at.year)) ?? int(cell(row, at.released).slice(0, 4));
    const original = cell(row, at.original);
    const seen = rating !== undefined || !list;
    rows.push({
      imdbId,
      title,
      originalTitle: original && original !== title ? original : undefined,
      year,
      kind,
      rating,
      ratedAt: day(cell(row, at.rated)),
      watched: seen,
      want: !seen,
      genres: genresFromImdb(cell(row, at.genres)),
      directors: cell(row, at.directors)
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean)
        .slice(0, 3),
      runtime: int(cell(row, at.runtime)),
      imdbRating: float(cell(row, at.imdb)),
      imdbVotes: int(cell(row, at.votes))
    });
  }
  return { source: 'imdb', rows, skipped, counts: tally(rows) };
}

/** Файлы выгрузки Letterboxd, которые мы читаем. Остальное в архиве — отзывы, списки, комментарии. */
export const LETTERBOXD_FILES = ['ratings.csv', 'watched.csv', 'watchlist.csv', 'diary.csv', 'likes/films.csv'] as const;

type LbEntry = ImportRow & { key: string };

/**
 * Letterboxd: ZIP из «Settings → Data → Export your data» или один из его
 * файлов. В нём только название, год, ссылка и оценка — жанры, режиссёров и
 * постеры потом даёт TMDB.
 *
 * Строки разных файлов сводятся по названию с годом: ссылка в дневнике — на
 * запись дневника, а не на фильм, по ней фильм не найти. Ссылку на фильм берём
 * из оценок, просмотров и «хочу глянуть».
 */
export function parseLetterboxd(files: Record<string, string>): Parsed {
  const byKey = new Map<string, LbEntry>();
  let skipped = 0;

  const read = (name: string, apply: (entry: LbEntry, row: string[], at: Record<string, number>) => void) => {
    const text = files[name];
    if (!text) return;
    const [first, ...body] = parseCsv(text);
    const head = header(first ?? []);
    const at = {
      date: col(head, 'date'),
      name: col(head, 'name'),
      year: col(head, 'year'),
      uri: col(head, 'letterboxd uri'),
      rating: col(head, 'rating'),
      watched: col(head, 'watched date')
    };
    if (at.name < 0) return;
    for (const row of body) {
      const title = cell(row, at.name);
      if (!title) {
        skipped += 1;
        continue;
      }
      const year = int(cell(row, at.year));
      const key = matchKeyOf(title, year);
      let entry = byKey.get(key);
      if (!entry) {
        entry = { key, title, year, kind: 'movie', watched: false, want: false };
        byKey.set(key, entry);
      }
      apply(entry, row, at);
    }
  };

  const filmUri = (raw: string) => (/^https:\/\/boxd\.it\/[A-Za-z0-9]+$/.test(raw) ? raw : undefined);
  const stars = (raw: string) => {
    const n = float(raw);
    return n && n > 0 && n <= 5 ? Math.max(1, Math.min(10, Math.round(n * 2))) : undefined;
  };

  read('watched.csv', (entry, row, at) => {
    entry.watched = true;
    entry.letterboxdUri ??= filmUri(cell(row, at.uri));
    entry.ratedAt ??= day(cell(row, at.date));
  });
  read('diary.csv', (entry, row, at) => {
    entry.watched = true;
    const when = day(cell(row, at.watched)) ?? day(cell(row, at.date));
    // Дневник — история, оценка в нём та, что стояла в тот вечер. Берём самую
    // свежую запись, если в ratings.csv её не перекроют.
    if (when && (!entry.ratedAt || when >= entry.ratedAt)) {
      entry.ratedAt = when;
      const rating = stars(cell(row, at.rating));
      if (rating) entry.rating = rating;
    }
  });
  read('ratings.csv', (entry, row, at) => {
    entry.watched = true;
    entry.letterboxdUri = filmUri(cell(row, at.uri)) ?? entry.letterboxdUri;
    const rating = stars(cell(row, at.rating));
    if (rating) entry.rating = rating;
    entry.ratedAt = day(cell(row, at.date)) ?? entry.ratedAt;
  });
  read('watchlist.csv', (entry, row, at) => {
    entry.want = !entry.watched;
    entry.letterboxdUri ??= filmUri(cell(row, at.uri));
    entry.ratedAt ??= day(cell(row, at.date));
  });
  read('likes/films.csv', (entry, row, at) => {
    entry.liked = true;
    entry.letterboxdUri ??= filmUri(cell(row, at.uri));
  });

  const rows: ImportRow[] = [...byKey.values()].map(({ key: _key, ...row }) => row);
  return { source: 'letterboxd', rows, skipped, counts: tally(rows) };
}

/**
 * Один файл Letterboxd без архива: по имени, если оно знакомое, иначе по
 * колонкам — с оценкой это ratings.csv, с «Watched Date» — дневник, без них —
 * просмотры (у watchlist.csv заголовок тот же, поэтому имя важно).
 */
export function letterboxdFileName(name: string, text: string): string {
  const base = name.toLowerCase().split(/[\\/]/).pop() ?? '';
  if ((LETTERBOXD_FILES as readonly string[]).includes(base)) return base;
  if (base === 'films.csv') return 'likes/films.csv';
  const first = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0].toLowerCase();
  if (first.includes('watched date')) return 'diary.csv';
  if (first.includes('rating')) return 'ratings.csv';
  return 'watched.csv';
}

export function looksLikeLetterboxd(text: string): boolean {
  const first = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0].toLowerCase();
  return first.includes('letterboxd uri') || (first.includes('name') && first.includes('year'));
}

/** Пачка импорта — не больше двухсот строк: доли секунды на базу, без таймаута функции. */
export const IMPORT_BATCH = 200;
