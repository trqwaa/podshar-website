import 'server-only';

import { genresFromTmdb, type Genre, type Kind } from './genres';

/**
 * TMDB: постеры, описания на четырёх языках, люди, слова и рекомендации.
 *
 * Только при импорте и по действию человека — рендер сюда не ходит (правило
 * сайта: чужой API ждала бы каждая страница). Всё нужное ложится снимком в
 * `cinema_titles`, картинки — путём, а сами они идут через наш маршрут.
 *
 * Ключ — `TMDB_API_KEY`: годится и v4 «API Read Access Token» (длинный, с
 * `eyJ`), и v3 «API Key». Нет ключа — `tmdbConfigured()` ложь, и кино живёт на
 * том, что пришло в CSV IMDb.
 *
 * Один тайтл — один запрос: `append_to_response` приносит людей, слова,
 * рекомендации, переводы и внешние номера разом.
 */

const BASE = 'https://api.themoviedb.org/3';
const TIMEOUT_MS = 8000;

export const tmdbConfigured = () => Boolean(process.env.TMDB_API_KEY?.trim());

export type TmdbRef = { kind: 'movie' | 'tv'; id: number };
export const refKey = (ref: TmdbRef) => `${ref.kind === 'movie' ? 'm' : 't'}${ref.id}`;

export type TmdbTitle = {
  ref: TmdbRef;
  imdbId: string | null;
  kind: Kind;
  title: string;
  originalTitle: string | null;
  year: number | null;
  names: Partial<Record<'en' | 'ru' | 'uk' | 'de', string>>;
  overviews: Partial<Record<'en' | 'ru' | 'uk' | 'de', string>>;
  genres: Genre[];
  keywords: string[];
  directors: string[];
  writers: string[];
  cast: string[];
  countries: string[];
  language: string | null;
  runtime: number | null;
  seasons: number | null;
  collection: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  /** Ключи трейлеров на YouTube, лучший первым. */
  trailers: string[];
  rating: number | null;
  votes: number | null;
  popularity: number | null;
  recs: string[];
};

type Json = Record<string, unknown>;

async function get(path: string, params: Record<string, string> = {}): Promise<Json | null> {
  const key = process.env.TMDB_API_KEY?.trim();
  if (!key) return null;
  const bearer = key.startsWith('eyJ');
  const query = new URLSearchParams(bearer ? params : { ...params, api_key: key });
  const url = `${BASE}${path}?${query}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      headers: { accept: 'application/json', ...(bearer ? { authorization: `Bearer ${key}` } : {}) },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (res.status === 429) {
      // Потолок TMDB — около сорока запросов в секунду с адреса. Ждём, сколько попросит.
      const wait = Number(res.headers.get('retry-after')) || 1;
      await new Promise((resolve) => setTimeout(resolve, Math.min(5, wait) * 1000));
      continue;
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`tmdb ${res.status} ${path}`);
    return (await res.json()) as Json;
  }
  throw new Error(`tmdb 429 ${path}`);
}

const arr = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const yearOf = (v: unknown) => {
  const s = str(v);
  return s && /^\d{4}/.test(s) ? Number(s.slice(0, 4)) : null;
};

/** IMDb tt… → TMDB. Сериал с фильмом под одним номером не живут: берём то, что совпало по виду. */
export async function findByImdb(imdbId: string, series: boolean): Promise<TmdbRef | null> {
  const json = await get(`/find/${imdbId}`, { external_source: 'imdb_id' });
  if (!json) return null;
  const movie = num(arr(json.movie_results)[0]?.id);
  const tv = num(arr(json.tv_results)[0]?.id);
  if (series && tv) return { kind: 'tv', id: tv };
  if (movie) return { kind: 'movie', id: movie };
  if (tv) return { kind: 'tv', id: tv };
  return null;
}

/**
 * Letterboxd → TMDB по названию и году. Letterboxd сам стоит на TMDB, и
 * название у него английское, как у TMDB, — совпадает почти всегда. Сначала
 * строго по году премьеры, потом по любому году выхода, потом ±1 год.
 */
export async function searchByTitle(title: string, year: number | null, series = false): Promise<TmdbRef | null> {
  const kind = series ? 'tv' : 'movie';
  const yearParam = series ? 'first_air_date_year' : 'primary_release_year';
  const tries: Record<string, string>[] = year
    ? [{ [yearParam]: String(year) }, ...(series ? [] : [{ year: String(year) }]), {}]
    : [{}];
  for (const extra of tries) {
    const json = await get(`/search/${kind}`, { query: title, include_adult: 'false', language: 'en-US', page: '1', ...extra });
    const results = arr(json?.results);
    const hit =
      Object.keys(extra).length > 0
        ? results[0]
        : results.find((r) => {
            const y = yearOf(series ? r.first_air_date : r.release_date);
            return !year || (y !== null && Math.abs(y - year) <= 1);
          });
    const id = num(hit?.id);
    if (id) return { kind, id };
  }
  return null;
}

/** Кандидат поиска «найти и оценить»: что показать в строке до того, как тайтл заведён. */
export type TmdbHit = { ref: TmdbRef; title: string; original: string | null; year: number | null; poster: string | null };

const TMDB_LANG = { ru: 'ru-RU', uk: 'uk-UA', en: 'en-US', de: 'de-DE' } as const;

/**
 * Поиск по TMDB списком — для «найти и оценить» в профиле: «зелёная миля»
 * находит «The Green Mile», потому что TMDB ищет и по переводам. Только по
 * действию человека (Enter или кнопка), не на каждую букву. Фильмы и сериалы,
 * людей и прочее — мимо; сверху — то, что TMDB считает самым известным.
 */
export async function searchMany(query: string, lang: keyof typeof TMDB_LANG, limit = 8): Promise<TmdbHit[]> {
  const json = await get('/search/multi', { query, include_adult: 'false', language: TMDB_LANG[lang], page: '1' });
  return arr(json?.results)
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .flatMap((r): TmdbHit[] => {
      const id = num(r.id);
      const tv = r.media_type === 'tv';
      const title = str(tv ? r.name : r.title);
      if (!id || !title) return [];
      const original = str(tv ? r.original_name : r.original_title);
      return [
        {
          ref: { kind: tv ? 'tv' : 'movie', id },
          title,
          original: original && original !== title ? original : null,
          year: yearOf(tv ? r.first_air_date : r.release_date),
          poster: str(r.poster_path)
        }
      ];
    })
    .slice(0, limit);
}

/**
 * Фильм из афиши кинотеатра → TMDB: постер и рейтинг для вкладки «афиша».
 * Сначала по IMDb-номеру (у blue он есть), потом по названию — оригинальному,
 * если кинотеатр его дал. Один-два запроса; найденное афиша запоминает.
 */
export async function lookupFilm({ imdb, title }: { imdb: string | null; title: string }): Promise<{ ref: TmdbRef; poster: string | null; rating: number | null; genres: Genre[] } | null> {
  if (!tmdbConfigured()) return null;
  const pick = (r: Json | undefined, kind: 'movie' | 'tv') => {
    const id = num(r?.id);
    const genres = genresFromTmdb(((r?.genre_ids as unknown[]) ?? []).filter((g): g is number => typeof g === 'number'));
    return id ? { ref: { kind, id }, poster: str(r?.poster_path), rating: num(r?.vote_count) && (num(r?.vote_count) as number) >= 20 ? num(r?.vote_average) : null, genres } : null;
  };
  if (imdb) {
    const json = await get(`/find/${imdb}`, { external_source: 'imdb_id' });
    const hit = pick(arr(json?.movie_results)[0], 'movie') ?? pick(arr(json?.tv_results)[0], 'tv');
    if (hit) return hit;
  }
  const json = await get('/search/movie', { query: title, include_adult: 'false', language: 'en-US', page: '1' });
  return pick(arr(json?.results)[0], 'movie');
}

const LANGS = ['ru', 'uk', 'de'] as const;

export async function details(ref: TmdbRef): Promise<TmdbTitle | null> {
  const tv = ref.kind === 'tv';
  const json = await get(`/${ref.kind}/${ref.id}`, {
    language: 'en-US',
    append_to_response: `${tv ? 'aggregate_credits' : 'credits'},keywords,recommendations,translations,external_ids,videos`,
    // Трейлеры: на английском и без языка (часто тизер без слов), ru/uk/de — на случай, если английского нет.
    include_video_language: 'en,null,ru,uk,de'
  });
  if (!json) return null;

  const title = str(tv ? json.name : json.title) ?? str(tv ? json.original_name : json.original_title);
  if (!title) return null;
  const original = str(tv ? json.original_name : json.original_title);

  const names: TmdbTitle['names'] = { en: title };
  const overviews: TmdbTitle['overviews'] = {};
  const en = str(json.overview);
  if (en) overviews.en = en;
  const translations = arr((json.translations as Json | undefined)?.translations);
  for (const lang of LANGS) {
    // Немецкий — из Германии, если есть: швейцарский перевод у TMDB редок.
    const t =
      translations.find((x) => x.iso_639_1 === lang && (lang !== 'de' || x.iso_3166_1 === 'DE')) ??
      translations.find((x) => x.iso_639_1 === lang);
    const data = (t?.data ?? {}) as Json;
    const name = str(tv ? data.name : data.title);
    const overview = str(data.overview);
    if (name) names[lang] = name;
    if (overview) overviews[lang] = overview;
  }

  const credits = (json[tv ? 'aggregate_credits' : 'credits'] ?? {}) as Json;
  const cast = arr(credits.cast)
    .sort((a, b) => (num(a.order) ?? 99) - (num(b.order) ?? 99))
    .map((c) => str(c.name))
    .filter((n): n is string => Boolean(n))
    .slice(0, 8);
  const crew = arr(credits.crew);
  const jobOf = (c: Json) => str(c.job) ?? str(arr(c.jobs)[0]?.job);
  const directors = tv
    ? []
    : [...new Set(crew.filter((c) => jobOf(c) === 'Director').map((c) => str(c.name)).filter((n): n is string => Boolean(n)))].slice(0, 3);
  const writers = [
    ...new Set(
      (tv
        ? arr(json.created_by).map((c) => str(c.name))
        : crew.filter((c) => ['Screenplay', 'Writer', 'Story', 'Novel'].includes(jobOf(c) ?? '')).map((c) => str(c.name))
      ).filter((n): n is string => Boolean(n))
    )
  ].slice(0, 4);

  const keywords = arr(((json.keywords ?? {}) as Json)[tv ? 'results' : 'keywords'])
    .map((k) => str(k.name)?.toLowerCase())
    .filter((k): k is string => Boolean(k))
    .slice(0, 25);

  const countries = [
    ...new Set([
      ...(Array.isArray(json.origin_country) ? (json.origin_country as unknown[]).map(str) : []),
      ...arr(json.production_countries).map((c) => str(c.iso_3166_1))
    ].filter((c): c is string => Boolean(c)))
  ].slice(0, 3);

  const recs = arr(((json.recommendations ?? {}) as Json).results)
    .map((r) => {
      const id = num(r.id);
      const media = str(r.media_type) ?? ref.kind;
      return id && (media === 'movie' || media === 'tv') ? refKey({ kind: media, id }) : null;
    })
    .filter((k): k is string => Boolean(k))
    .slice(0, 20);

  const runtime = tv ? num(arr(json.episode_run_time)[0] as unknown) ?? num((json.last_episode_to_air as Json | null)?.runtime) : num(json.runtime);
  const imdbId = str(((json.external_ids ?? {}) as Json).imdb_id) ?? str(json.imdb_id);
  const trailers = trailersOf(arr(((json.videos ?? {}) as Json).results));

  return {
    ref,
    imdbId: imdbId && /^tt\d+$/.test(imdbId) ? imdbId : null,
    kind: tv ? (str(json.type) === 'Miniseries' ? 'mini' : 'series') : 'movie',
    title,
    originalTitle: original && original !== title ? original : null,
    year: yearOf(tv ? json.first_air_date : json.release_date),
    names,
    overviews,
    genres: genresFromTmdb(arr(json.genres).map((g) => num(g.id)).filter((g): g is number => g !== null)),
    keywords,
    directors,
    writers,
    cast,
    countries,
    language: str(json.original_language),
    runtime: runtime && runtime > 0 ? runtime : null,
    seasons: tv ? num(json.number_of_seasons) : null,
    collection: num(((json.belongs_to_collection ?? null) as Json | null)?.id ?? null),
    posterPath: str(json.poster_path),
    backdropPath: str(json.backdrop_path),
    trailers,
    rating: num(json.vote_average),
    votes: num(json.vote_count),
    popularity: num(json.popularity),
    recs
  };
}

/**
 * Трейлеры для ленты: только YouTube, только ключи из 11 знаков, до четырёх,
 * лучший первым — официальный трейлер на английском, потом любой трейлер,
 * потом тизер. Несколько, потому что ролик бывает запрещён к показу на чужих
 * сайтах или в Швейцарии, и это видно только при попытке сыграть.
 */
export function trailersOf(videos: Json[]): string[] {
  const ok = videos.filter(
    (v) => v.site === 'YouTube' && typeof v.key === 'string' && /^[A-Za-z0-9_-]{11}$/.test(v.key) && (v.type === 'Trailer' || v.type === 'Teaser')
  );
  const score = (v: Json) =>
    (v.type === 'Trailer' ? 4 : 2) + (v.official === true ? 2 : 0) + (v.iso_639_1 === 'en' ? 1 : 0);
  return [...new Set(ok.sort((a, b) => score(b) - score(a)).map((v) => v.key as string))].slice(0, 4);
}

/** По `limit` за раз: TMDB держит около сорока в секунду, функция — десяток секунд. */
export async function mapLimit<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const k = next++;
        out[k] = await work(items[k]);
      }
    })
  );
  return out;
}
