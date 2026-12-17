/**
 * Ещё четыре площадки → строки импорта: Кинопоиск, Shikimori, MyAnimeList,
 * Trakt (NellleT, 17 декабря 2026). Как `parse.ts` — в браузере, без React и
 * базы; сервер проверяет каждую строку заново.
 *
 * Что у каждой:
 * - **Trakt** — «Settings → Data → Export»: ZIP с JSON (`ratings-movies.json`,
 *   `watched-shows.json`, `watchlist*.json`, `history*.json` …). У каждого
 *   тайтла номера IMDb и TMDB — склеивается точно, без поиска по названию.
 * - **MyAnimeList** — «Export My Anime List»: `animelist_….xml.gz`. Тот же XML
 *   отдаёт и Shikimori («экспорт в формате MAL»). Года в нём нет — TMDB ищет
 *   по названию.
 * - **Shikimori** — свой JSON-экспорт списка аниме: название латиницей и
 *   по-русски, оценка, статус. Фильм это или сериал, он не говорит.
 * - **Кинопоиск** — своей кнопки выгрузки больше нет. Читается старый
 *   «экспорт оценок в Excel» (на деле HTML-таблица, часто в windows-1251) и
 *   любой CSV с колонками названия, года и оценки — по заголовкам, на русском
 *   или английском.
 *
 * Шкала везде 1–10 (у всех четырёх она такая); 0 — «без оценки».
 */

import { parseCsv } from '@/lib/gym/csv';

import { matchKeyOf, type Kind } from './genres';
import type { ImportRow, Parsed } from './parse';

const tally = (rows: ImportRow[]) => ({
  rated: rows.filter((r) => r.rating !== undefined).length,
  watched: rows.filter((r) => r.watched).length,
  want: rows.filter((r) => r.want && !r.watched).length
});

const score = (raw: unknown): number | undefined => {
  const n = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(',', '.'));
  return Number.isFinite(n) && n >= 1 && n <= 10 ? Math.round(n) : undefined;
};
const yearOf = (raw: unknown): number | undefined => {
  const n = Number(String(raw ?? '').match(/\d{4}/)?.[0]);
  return n >= 1870 && n <= 2100 ? n : undefined;
};
const dayOf = (raw: unknown): string | undefined => {
  const s = String(raw ?? '');
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso && iso[1] !== '0000') return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const eu = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  return eu ? `${eu[3]}-${eu[2].padStart(2, '0')}-${eu[1].padStart(2, '0')}` : undefined;
};
const text = (raw: unknown) => (typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? String(raw) : '');

/** Одна строка на тайтл: из разных файлов выгрузки — сливаем, оценка и просмотр сильнее «хочу». */
function merge(into: Map<string, ImportRow>, key: string, row: ImportRow) {
  const had = into.get(key);
  if (!had) {
    into.set(key, row);
    return;
  }
  had.rating = row.rating ?? had.rating;
  had.ratedAt = row.ratedAt && (!had.ratedAt || row.ratedAt > had.ratedAt) ? row.ratedAt : had.ratedAt;
  had.watched = had.watched || row.watched;
  had.want = !had.watched && (had.want || row.want);
  had.imdbId ??= row.imdbId;
  had.tmdb ??= row.tmdb;
}

// ─── Trakt ──────────────────────────────────────────────────────────────────

type Json = Record<string, unknown>;

export const isTraktFile = (path: string) => /\.json$/i.test(path) && !/(^|\/)(user|settings|profile|comments|lists?-)/.test(path);

/** Похоже ли на выгрузку Trakt: массив записей с `movie` или `show` и номерами `ids`. */
export function looksLikeTrakt(raw: string): boolean {
  const s = raw.trimStart();
  return s.startsWith('[') && /"(movie|show)"\s*:\s*\{/.test(s.slice(0, 4000)) && /"ids"\s*:/.test(s.slice(0, 4000));
}

export function parseTrakt(files: Record<string, string>): Parsed {
  const byKey = new Map<string, ImportRow>();
  let skipped = 0;
  for (const [path, raw] of Object.entries(files)) {
    let list: unknown;
    try {
      list = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!Array.isArray(list)) continue;
    const name = path.toLowerCase();
    for (const item of list as Json[]) {
      const isShow = Boolean(item.show) && !item.episode && !item.season;
      const obj = (item.movie ?? (isShow ? item.show : null)) as Json | null;
      if (!obj) {
        skipped += 1;
        continue;
      }
      const ids = (obj.ids ?? {}) as Json;
      const title = text(obj.title);
      if (!title) {
        skipped += 1;
        continue;
      }
      const year = yearOf(obj.year);
      const imdb = text(ids.imdb).match(/^tt\d{5,10}$/)?.[0];
      const tmdb = typeof ids.tmdb === 'number' ? `${isShow ? 't' : 'm'}${ids.tmdb}` : undefined;
      const rating = score(item.rating);
      // Что это за файл: оценки, просмотры, история — «смотрел»; список — «хочу».
      const listed = /watchlist/.test(name) || ('listed_at' in item && !('rating' in item) && !('plays' in item));
      const seen = rating !== undefined || /watched|history|ratings/.test(name) || 'plays' in item || 'watched_at' in item;
      const kind: Kind = isShow ? 'series' : 'movie';
      merge(byKey, imdb ?? tmdb ?? matchKeyOf(title, year), {
        imdbId: imdb,
        tmdb,
        title,
        year,
        kind,
        rating,
        ratedAt: dayOf(item.rated_at ?? item.last_watched_at ?? item.watched_at ?? item.listed_at),
        watched: seen && !listed,
        want: listed && !seen
      });
    }
  }
  const rows = [...byKey.values()];
  return { source: 'trakt', rows, skipped, counts: tally(rows) };
}

// ─── MyAnimeList XML (и Shikimori в формате MAL) ────────────────────────────

export const looksLikeMalXml = (raw: string) => /<myanimelist>/i.test(raw.slice(0, 2000)) || /<anime>\s*<series_animedb_id>/i.test(raw.slice(0, 20_000));

const tag = (block: string, name: string) => {
  const m = block.match(new RegExp(`<${name}>\\s*(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))\\s*</${name}>`, 'i'));
  return (m?.[1] ?? m?.[2] ?? '').trim();
};

/** Тип MAL → вид каталога. Клипы — мимо: это не кино. */
const malKind = (type: string): Kind | null => {
  const t = type.toLowerCase();
  if (t === 'music') return null;
  if (t === 'movie') return 'movie';
  return 'series';
};

export function parseMalXml(raw: string, source: 'mal' | 'shikimori' = 'mal'): Parsed {
  const byKey = new Map<string, ImportRow>();
  let skipped = 0;
  for (const block of raw.split(/<anime>/i).slice(1)) {
    const title = tag(block, 'series_title');
    const kind = malKind(tag(block, 'series_type'));
    if (!title || !kind) {
      skipped += 1;
      continue;
    }
    const status = tag(block, 'my_status').toLowerCase().replace(/[\s_-]+/g, '');
    const rating = score(tag(block, 'my_score'));
    const want = status === 'plantowatch' || status === 'planned' || status === '6';
    merge(byKey, `mal:${tag(block, 'series_animedb_id') || title}`, {
      title,
      kind,
      genres: ['animation'],
      rating,
      ratedAt: dayOf(tag(block, 'my_finish_date')) ?? dayOf(tag(block, 'my_start_date')),
      watched: !want,
      want
    });
  }
  const rows = [...byKey.values()];
  return { source, rows, skipped, counts: tally(rows) };
}

// ─── Shikimori JSON ─────────────────────────────────────────────────────────

export function looksLikeShikimori(raw: string): boolean {
  const s = raw.trimStart();
  return s.startsWith('[') && /"target_title"\s*:/.test(s.slice(0, 4000));
}

export function parseShikimori(raw: string): Parsed {
  const list = JSON.parse(raw) as Json[];
  const byKey = new Map<string, ImportRow>();
  let skipped = 0;
  for (const item of Array.isArray(list) ? list : []) {
    const title = text(item.target_title);
    if (!title || (item.target_type && text(item.target_type).toLowerCase() !== 'anime')) {
      skipped += 1;
      continue;
    }
    const status = text(item.status).toLowerCase();
    const want = status === 'planned';
    const ru = text(item.target_title_ru);
    merge(byKey, `shiki:${text(item.target_id) || title}`, {
      title,
      originalTitle: ru && ru !== title ? ru : undefined,
      // Фильм или сериал, Shikimori не говорит: ищем как сериал, TMDB поправит.
      kind: 'series',
      genres: ['animation'],
      rating: score(item.score),
      watched: !want,
      want
    });
  }
  const rows = [...byKey.values()];
  return { source: 'shikimori', rows, skipped, counts: tally(rows) };
}

// ─── Кинопоиск ──────────────────────────────────────────────────────────────

/** Таблица оценок Кинопоиска — HTML («экспорт в Excel») или CSV: по словам заголовка. */
export function looksLikeKinopoisk(raw: string): boolean {
  const head = raw.slice(0, 6000).toLowerCase();
  return /кинопоиск|kinopoisk|русскоязычное назв|моя оценка/.test(head) || (/назван/.test(head) && /год/.test(head) && /оценк/.test(head));
}

/** Строки HTML-таблицы → ячейки. Старый экспорт Кинопоиска — это `<table>` в файле .xls. */
function htmlTable(raw: string): string[][] {
  const strip = (s: string) =>
    s
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#0?39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  return raw
    .split(/<tr[\s>]/i)
    .slice(1)
    .map((tr) => [...tr.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => strip(m[1])))
    .filter((cells) => cells.length > 1);
}

export function parseKinopoisk(raw: string): Parsed {
  const table = /<table/i.test(raw) ? htmlTable(raw) : parseCsv(raw);
  // Заголовок — первая строка, где есть «название»/«title».
  const at = table.findIndex((r) => r.some((c) => /назван|title|name/i.test(c)));
  if (at < 0) return { source: 'kinopoisk', rows: [], skipped: table.length, counts: tally([]) };
  const head = table[at].map((c) => c.trim().toLowerCase());
  const find = (...re: RegExp[]) => {
    for (const r of re) {
      const i = head.findIndex((h) => r.test(h));
      if (i >= 0) return i;
    }
    return -1;
  };
  const col = {
    ru: find(/русскоязычное/, /^название$/, /name.?ru/, /^название/, /^title$/, /^name$/),
    original: find(/оригинальн/, /name.?en/, /original/),
    year: find(/^год/, /^year/),
    rating: find(/моя оценка/, /^оценка/, /user.?rating/, /my.?rating/, /^rating$/, /^vote/, /^score/),
    date: find(/^дата/, /date/),
    type: find(/^тип/, /^type/),
    imdb: find(/imdb.?id/, /^imdb$/)
  };
  if (col.ru < 0 && col.original < 0) return { source: 'kinopoisk', rows: [], skipped: table.length, counts: tally([]) };

  const byKey = new Map<string, ImportRow>();
  let skipped = 0;
  for (const row of table.slice(at + 1)) {
    const cell = (i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');
    let ru = cell(col.ru);
    const original = cell(col.original);
    const series = /сериал|series|tv/i.test(cell(col.type)) || /\((мини-)?сериал/i.test(ru);
    ru = ru.replace(/\s*\((мини-)?сериал[^)]*\)\s*/i, '').trim();
    const year = yearOf(cell(col.year)) ?? yearOf(ru.match(/\((\d{4})\)/)?.[1]);
    ru = ru.replace(/\s*\(\d{4}\)\s*$/, '').trim();
    // Для TMDB лучше оригинальное название; русское — на случай, если его нет.
    const title = original || ru;
    if (!title) {
      skipped += 1;
      continue;
    }
    const rating = score(cell(col.rating));
    const imdb = cell(col.imdb).match(/tt\d{5,10}/)?.[0];
    merge(byKey, imdb ?? matchKeyOf(title, year), {
      imdbId: imdb,
      title,
      originalTitle: original && ru && ru !== original ? ru : undefined,
      year,
      kind: series ? 'series' : 'movie',
      rating,
      ratedAt: dayOf(cell(col.date)),
      // Строка в таблице оценок — просмотрено, даже если оценка не стоит.
      watched: true,
      want: false
    });
  }
  const rows = [...byKey.values()];
  return { source: 'kinopoisk', rows, skipped, counts: tally(rows) };
}

/**
 * Текст файла, который мог прийти в windows-1251: старый экспорт Кинопоиска
 * и «Excel»-таблицы. UTF-8 сначала; полно битых знаков или кодировка
 * объявлена — перечитать как cp1251.
 */
export function decodeText(bytes: ArrayBuffer): string {
  const utf = new TextDecoder('utf-8').decode(bytes);
  const broken = (utf.match(/�/g) ?? []).length;
  if (broken > 3 || /charset=["']?windows-1251/i.test(utf.slice(0, 2000))) {
    try {
      return new TextDecoder('windows-1251').decode(bytes);
    } catch {
      return utf;
    }
  }
  return utf;
}
