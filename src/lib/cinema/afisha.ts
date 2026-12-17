import 'server-only';

import { prisma } from '@/lib/db';
import { authConfigured } from '@/lib/auth/config';
import type { Genre } from './genres';
import { lookupFilm, mapLimit, refKey } from './tmdb';

/**
 * Афиша: что идёт в кино, куда трое реально ходят, — Arena у Sihlcity и
 * blue Cinema в Цюрихе (NellleT, 17 декабря 2026: «отдельная вкладка для ирл
 * встреч»). Сеанс одним нажатием ложится в общий календарь.
 *
 * Ни у кого из них открытого API нет, поэтому:
 * - **Arena** — страница программы на каждый день
 *   (`/de/sihlcity/programm/tickets-kaufen?StartDate=YYYYMMDD`), разбор
 *   разметки: блок фильма, внутри — контейнер на каждую версию языка, в нём
 *   времена с залом и ссылкой на билеты.
 * - **blue Cinema** — тот JSON, что тянет их собственная страница кинотеатра
 *   (`/api/screenings/list?cinemaIds=…`): сеансы с залом, языком, началом и
 *   концом и фильмы с IMDb-номером. Около мегабайта на кинотеатр — поэтому
 *   только снимком, раз в несколько часов.
 *
 * **Рендер туда не ходит.** Снимок лежит в `countdowns` без миграции
 * (`cinema-afisha:<кинотеатр>`, JSON в `label`, время снимка в `targetAt`),
 * вкладка спрашивает его действием после отрисовки, а устаревший снимок
 * переснимается в `after()` — после ответа, пока человек уже смотрит старый.
 *
 * Постеры — путь TMDB и наш `/api/cinema/poster`: браузер в CDN кинотеатров
 * не ходит. TMDB — по IMDb-номеру у blue, по оригинальному названию у Arena;
 * найденное запоминается в снимке, второй раз не ищется.
 *
 * Вёрстка их страниц может поменяться в любой день — тогда кинотеатр просто
 * пуст, а в логе `[podshar] afisha`. Правка — здесь, в разборе.
 */

export type Showing = {
  /** Начало, ISO с поясом. */
  at: string;
  /** Конец, если кинотеатр его знает (у blue — с рекламой). */
  until: string | null;
  screen: string;
  /** Язык как у кинотеатра: «DE», «EN/de,fr», «E/df». */
  lang: string;
  /** Оригинал без перевода — то, за чем ходят. */
  original: boolean;
  /** «4DX», «IMAX», «Onyx», «3D» — что-то сверх обычного. */
  extra: string | null;
  url: string;
};

export type AfishaFilm = {
  key: string;
  title: string;
  original: string | null;
  minutes: number | null;
  imdb: string | null;
  /** TMDB: `m123`, постер и рейтинг — найденное однажды. */
  tmdb: string | null;
  poster: string | null;
  rating: number | null;
  /** Жанры TMDB — по ним «рекомендуемое» прикидывает вкус троих. */
  genres?: Genre[];
  /** Премьера в Швейцарии, если кинотеатр её знает (`YYYY-MM-DD`). */
  premiere: string | null;
  url: string;
  shows: Showing[];
};

/**
 * Версия формата снимка: поменялся состав полей (жанры — с 17 декабря 2026) —
 * поднять, и старые снимки переснимутся при первом же открытии афиши.
 */
const FORMAT = 2;

export type AfishaCinema = { id: CinemaId; fetchedAt: string; films: AfishaFilm[]; v?: number };

type Source = { name: string; kind: 'arena' | 'blue'; ref: string; stop: { id: string; name: string }; site: string };

/**
 * Кинотеатры афиши. Остановка — ближайшая к входу, по ней в календаре видно,
 * когда выезжать (номера — из справочника SBB, проверены 17 декабря 2026).
 * Ещё кинотеатр blue — строка с его id из `/de/filter/api`.
 */
export const CINEMAS = {
  'arena-sihlcity': { name: 'Arena Sihlcity', kind: 'arena', ref: 'sihlcity', stop: { id: '8591365', name: 'Zürich, Sihlcity' }, site: 'https://www.arena.ch/de/sihlcity/programm' },
  'abaton': { name: 'Abaton', kind: 'blue', ref: '565d43d4-136b-473b-bed8-68237088c5fb', stop: { id: '8503020', name: 'Zürich Hardbrücke' }, site: 'https://www.bluecinema.ch/de/cinemas/abaton-zuerich' },
  'capitol': { name: 'Capitol', kind: 'blue', ref: '8b8e41ef-4836-4d0c-90ce-72a7a4cfdb09', stop: { id: '8588078', name: 'Zürich, Central' }, site: 'https://www.bluecinema.ch/de/cinemas/capitol-zuerich' },
  'corso': { name: 'Corso', kind: 'blue', ref: 'cc9b2e82-3ec8-4681-a06b-a8fc9f1d0b9d', stop: { id: '8576193', name: 'Zürich, Bellevue' }, site: 'https://www.bluecinema.ch/de/cinemas/corso-zuerich' },
  'metropol': { name: 'Metropol', kind: 'blue', ref: 'afa91289-6085-432a-9fbe-4b40d3f12d04', stop: { id: '8591381', name: 'Zürich, Stauffacher' }, site: 'https://www.bluecinema.ch/de/cinemas/metropol-zuerich' }
} as const satisfies Record<string, Source>;

export type CinemaId = keyof typeof CINEMAS;
export const CINEMA_IDS = Object.keys(CINEMAS) as CinemaId[];
export const isCinemaId = (v: unknown): v is CinemaId => typeof v === 'string' && v in CINEMAS;

/** Снимок старше — переснять после ответа. */
const FRESH_MS = 6 * 3600_000;
/** Сколько дней вперёд у Arena: дальше она и сама не продаёт. */
const ARENA_DAYS = 8;
const TIMEOUT_MS = 15_000;
const key = (id: CinemaId) => `cinema-afisha:${id}`;

async function get(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (podshar; private hub for three)', accept: 'text/html,application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
}

// ─── Arena ──────────────────────────────────────────────────────────────────

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, '')
    .trim();

/** Число Цюриха на дату: `20261219`. Пояс считает Intl, а не сдвиг руками. */
function zurichDays(count: number): string[] {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' });
  const now = Date.now();
  return Array.from({ length: count }, (_, k) => fmt.format(new Date(now + k * 86_400_000)).replace(/-/g, ''));
}

/** «2026-12-19» и «20:30» по Цюриху → ISO с поясом. */
function zurichIso(day: string, clock: string): string {
  const guess = new Date(`${day}T${clock}:00Z`);
  // Сколько Цюрих впереди UTC в этот момент: +1 зимой, +2 летом.
  const offset = (d: Date) => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Zurich', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d);
    const v = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    return Date.UTC(v('year'), v('month') - 1, v('day'), v('hour') % 24, v('minute')) - d.getTime();
  };
  return new Date(guess.getTime() - offset(guess)).toISOString();
}

export function parseArenaDay(html: string, day: string, site: string): AfishaFilm[] {
  const films: AfishaFilm[] = [];
  for (const block of html.split('<div class="movie-block').slice(1)) {
    const fid = block.match(/detail\?fid=(\d+)/)?.[1];
    const title = block.match(/<h2 class="movie-title"><a[^>]*>([\s\S]*?)<\/a>/)?.[1];
    if (!fid || !title) continue;
    const info = block.match(/<p class="movie-info">([\s\S]*?)<\/p>/)?.[1] ?? '';
    const original = info.match(/Originaltitel:\s*<i>([\s\S]*?)<\/i>/)?.[1];
    const minutes = Number(decode(info).match(/(\d{2,3})\s*Min\./)?.[1]) || null;
    const shows: Showing[] = [];
    for (const box of block.split('class="schedule-container"').slice(1)) {
      const lang = decode(box.match(/class="uk-margin-left sprache">([^<]+)</)?.[1] ?? '');
      const tip = box.match(/arn-language[^>]*uk-tooltip="title: ([^;"]+)/)?.[1] ?? '';
      for (const slot of box.split('timetable').slice(1)) {
        const url = slot.match(/href="([^"]+tickets\?oid=\d+[^"]*)"/)?.[1];
        // «Saal 9 3D / 4DX<br />Infinity Vision»: номер зала отдельно, особое — отдельно.
        const label = (slot.match(/<span class="uk-text-small">([\s\S]*?)<\/span>/)?.[1] ?? '').replace(/<br\s*\/?>/gi, ' ');
        const clock = slot.match(/<span class="uk-text-large">(\d{2}:\d{2})<\/span>/)?.[1];
        if (!url || !clock) continue;
        const screen = decode(label).match(/Saal\s*\d+/i)?.[0] ?? decode(label);
        const extra = ['4DX', 'Onyx', 'ScreenX', 'IMAX', '3D'].filter((x) => new RegExp(x, 'i').test(label)).join(' ') || null;
        shows.push({
          at: zurichIso(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`, clock),
          until: null,
          screen,
          lang,
          original: /^(EN|E)\b|Originalversion|^OV/i.test(lang) || (/Version mit/.test(tip) && !/^DE/.test(lang)),
          extra,
          url: decode(url)
        });
      }
    }
    if (!shows.length) continue;
    films.push({
      key: `arena:${fid}`,
      title: decode(title),
      original: original ? decode(original) : null,
      minutes,
      imdb: null,
      tmdb: null,
      poster: null,
      rating: null,
      premiere: null,
      url: `${site}/tickets-kaufen/detail?fid=${fid}`,
      shows
    });
  }
  return films;
}

async function fetchArena(src: Source): Promise<AfishaFilm[]> {
  const byFilm = new Map<string, AfishaFilm>();
  // Восемь дней — четыре запроса разом: по одному это полминуты в `after()`.
  const days = zurichDays(ARENA_DAYS);
  const pages = await mapLimit(days, 4, (day) =>
    get(`${src.site}/tickets-kaufen?StartDate=${day}`).catch((error) => {
      console.warn('[podshar] afisha arena:', day, error instanceof Error ? error.message : error);
      return '';
    })
  );
  for (const [k, day] of days.entries()) {
    for (const film of parseArenaDay(pages[k], day, src.site)) {
      const had = byFilm.get(film.key);
      if (had) {
        const seen = new Set(had.shows.map((s) => s.url));
        had.shows.push(...film.shows.filter((s) => !seen.has(s.url)));
      } else byFilm.set(film.key, film);
    }
  }
  return [...byFilm.values()];
}

// ─── blue Cinema ────────────────────────────────────────────────────────────

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (typeof v === 'string' ? (JSON.parse(v) as Json) : ((v ?? {}) as Json));
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function parseBlue(json: Json, src: Source): AfishaFilm[] {
  const movies = new Map<string, Json>();
  for (const m of (json.movies as Json[] | undefined) ?? []) {
    const id = String((m.systemdata as Json | undefined)?.documentId ?? '');
    if (id) movies.set(id, m.metadata as Json);
  }
  const byFilm = new Map<string, AfishaFilm>();
  for (const s of (json.screenings as Json[] | undefined) ?? []) {
    const meta = (s.metadata ?? {}) as Json;
    const data = obj(meta.screeningData);
    const movieId = String(((meta.movieReference as Json | undefined)?.reference as Json | undefined)?.id ?? '');
    const at = text(data.screeningTimeFrom) ?? text(meta.screeningTimeFrom);
    if (!movieId || !at) continue;
    let film = byFilm.get(movieId);
    if (!film) {
      const movie = movies.get(movieId) ?? {};
      const md = obj(movie.movieData);
      const de = (md.de ?? {}) as Json;
      const imdb = text(de.imdbId);
      const premiere = text(movie.premiereDate)?.slice(0, 10) ?? null;
      film = {
        key: `blue:${movieId}`,
        title: text(movie.title) ?? text(meta.title) ?? '?',
        original: text(de.originalTitle) ?? text(movie.titleEn),
        minutes: typeof de.duration === 'number' ? de.duration : null,
        imdb: imdb && /^\d{5,10}$/.test(imdb) ? `tt${imdb.padStart(7, '0')}` : null,
        tmdb: null,
        poster: null,
        rating: null,
        premiere,
        url: `https://www.bluecinema.ch/de/movies/${movieId}?cinemas=${src.ref}`,
        shows: []
      };
      byFilm.set(movieId, film);
    }
    const lang = [text(data.language) ?? text(meta.screeningLanguage), text(data.subtitles), text(data.subtitles2)].filter(Boolean).join('/');
    const features = (meta.screenFeatures as string[] | undefined) ?? [];
    const extra = features.find((f) => f && f !== 'Standard') ?? (text(meta.printType) === '3D' ? '3D' : null);
    film.shows.push({
      at: new Date(at).toISOString(),
      until: text(data.screeningTimeTo) ? new Date(text(data.screeningTimeTo) as string).toISOString() : null,
      screen: text(((meta.screenData ?? {}) as Json).name) ?? '',
      lang: lang || '?',
      original: text(data.speakingType) === 'ORG' && !/^DE/.test(lang) ? true : /^(EN|E)\b/.test(lang),
      extra: extra ?? null,
      url: film.url
    });
  }
  return [...byFilm.values()];
}

async function fetchBlue(src: Source): Promise<AfishaFilm[]> {
  const raw = await get(`https://www.bluecinema.ch/api/screenings/list?cinemaIds=${src.ref}&locale=de`);
  return parseBlue(JSON.parse(raw) as Json, src);
}

// ─── Снимок ─────────────────────────────────────────────────────────────────

/**
 * TMDB — только для новых фильмов: найденное в прошлом снимке (с жанрами)
 * переносится. Шесть запросов разом — потолок TMDB около сорока в секунду.
 */
async function withTmdb(films: AfishaFilm[], before: AfishaFilm[]): Promise<AfishaFilm[]> {
  const known = new Map(before.map((f) => [f.key, f]));
  return mapLimit(films, 6, async (film) => {
    const had = known.get(film.key);
    if (had?.tmdb && had.genres) return { ...film, tmdb: had.tmdb, poster: had.poster, rating: had.rating, genres: had.genres };
    const hit = await lookupFilm({ imdb: film.imdb, title: film.original ?? film.title }).catch(() => null);
    return hit ? { ...film, tmdb: refKey(hit.ref), poster: hit.poster, rating: hit.rating, genres: hit.genres } : film;
  });
}

async function readSnapshot(id: CinemaId): Promise<AfishaCinema | null> {
  const row = await prisma.countdown.findUnique({ where: { key: key(id) }, select: { label: true } });
  if (!row) return null;
  try {
    return JSON.parse(row.label) as AfishaCinema;
  } catch {
    return null;
  }
}

/** Переснять один кинотеатр. Прошедшие сеансы не хранятся. */
async function refresh(id: CinemaId): Promise<void> {
  const src: Source = CINEMAS[id];
  const before = await readSnapshot(id);
  const raw = src.kind === 'arena' ? await fetchArena(src) : await fetchBlue(src);
  const now = Date.now();
  const films = raw
    .map((f) => ({ ...f, shows: f.shows.filter((s) => Date.parse(s.at) > now - 3600_000).sort((a, b) => a.at.localeCompare(b.at)) }))
    .filter((f) => f.shows.length);
  const snapshot: AfishaCinema = { id, fetchedAt: new Date().toISOString(), films: await withTmdb(films, before?.films ?? []), v: FORMAT };
  await prisma.countdown.upsert({
    where: { key: key(id) },
    create: { key: key(id), label: JSON.stringify(snapshot), targetAt: new Date() },
    update: { label: JSON.stringify(snapshot), targetAt: new Date() }
  });
}

/** Переснимают сейчас — второй запрос того же процесса не идёт следом. */
const running = new Set<CinemaId>();

/** Переснять устаревшие — зовётся из `after()`, после ответа. */
export async function refreshStale(force = false): Promise<void> {
  if (!authConfigured()) return;
  const rows = await prisma.countdown.findMany({ where: { key: { in: CINEMA_IDS.map(key) } }, select: { key: true, targetAt: true, label: true } });
  const at = new Map(rows.map((r) => [r.key, r.targetAt.getTime()]));
  // Снимок старого формата — переснять, даже если свежий.
  const old = new Set(rows.filter((r) => !r.label.includes(`"v":${FORMAT}`)).map((r) => r.key));
  await Promise.all(
    CINEMA_IDS.filter((id) => force || old.has(key(id)) || Date.now() - (at.get(key(id)) ?? 0) > FRESH_MS)
      .filter((id) => !running.has(id))
      .map(async (id) => {
        running.add(id);
        try {
          await refresh(id);
        } catch (error) {
          console.warn('[podshar] afisha', id, error instanceof Error ? error.message : error);
        } finally {
          running.delete(id);
        }
      })
  );
}

/** Что лежит в снимках и устарело ли. Сеть не трогает. */
export async function afishaSnapshots(): Promise<{ cinemas: AfishaCinema[]; stale: boolean }> {
  if (!authConfigured()) return { cinemas: [], stale: false };
  const rows = await prisma.countdown.findMany({ where: { key: { in: CINEMA_IDS.map(key) } }, select: { label: true, targetAt: true } });
  const cinemas = rows.flatMap((r) => {
    try {
      return [JSON.parse(r.label) as AfishaCinema];
    } catch {
      return [];
    }
  });
  const stale = cinemas.length < CINEMA_IDS.length || cinemas.some((c) => c.v !== FORMAT) || rows.some((r) => Date.now() - r.targetAt.getTime() > FRESH_MS);
  return { cinemas, stale };
}

/** Один сеанс из снимка — календарь пишет только то, что правда есть в афише. */
export async function showingOf(cinema: CinemaId, film: string, at: string): Promise<{ film: AfishaFilm; show: Showing } | null> {
  const snap = await readSnapshot(cinema);
  const f = snap?.films.find((x) => x.key === film);
  const show = f?.shows.find((s) => s.at === at);
  return f && show ? { film: f, show } : null;
}
