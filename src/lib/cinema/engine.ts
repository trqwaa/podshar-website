/**
 * Рекомендатель кино: чистое вычисление, без базы, сети и модели.
 *
 * Лента зовёт его на каждое действие, мопс-киношник — инструментом, стенд
 * (`scripts/cinema-bench.ts`) — тысячами прогонов с подрезанными оценками.
 * Поэтому здесь ни одного импорта с сервера: на входе каталог признаков и
 * метки троих, на выходе — список с причинами.
 *
 * Сигналы, из которых складывается оценка кандидата:
 *
 *   content   вкус по признакам: жанры, слова, режиссёры, сценаристы, актёры,
 *             десятилетие, язык, страна, формат, тип, длина, франшиза. Оценки
 *             центрированы по среднему человека и делены на его разброс;
 *             вклад признака — сжатое к нулю среднее (`SHRINK`) плюс «тянет ли
 *             его к этому вообще» (подъём над ожидаемой долей в каталоге).
 *             Частый признак весит меньше редкого (IDF): драма есть почти у
 *             всех и почти ничего не значит. Сюда же, с потолком, — тихие
 *             баллы ленты (`points.ts`).
 *   near      близость к лучшим тайтлам человека (косинус по тем же
 *             признакам) минус близость к худшим.
 *   audience  рекомендации TMDB по поведению его зрителей: «кто любит X,
 *             смотрит Y» — у троих своей статистики мало, у TMDB её миллионы.
 *   friends   оценки двух других с весом по тому, насколько ваши вкусы
 *             совпадают на общих тайтлах (корреляция, сжатая по их числу).
 *   quality   рейтинг IMDb или TMDB, сжатый по числу голосов (байесовское
 *             среднее): 9.1 по сорока голосам — не 9.1.
 *   pop       сколько голосов вообще: известное смотрят чаще.
 *   session   этот заход: что только что смахнул и на чём задержался.
 *
 * Плотные сигналы нормируются по всем кандидатам z-оценкой, редкие (аудитория
 * и свои) — долями сильного (`graded`), поэтому веса ниже сравнимы между собой.
 *
 * Лента (`feed`) сверх этого: показанное отдыхает (`restOf`), соседние карточки
 * непохожи (MMR по последним восьми), и чем глубже заход, тем шире — первые
 * полтора десятка только самое близкое, дальше доля «чуть в сторону» растёт до
 * четверти. Свежее кончилось — идёт показанное раньше всего, а каталог тем
 * временем растёт (`wantedRefs`, `stockFor`). Веса подобраны стендом, цифры — в
 * `docs/CINEMA.md`.
 */

import { typeOf, type TitleType } from './genres';
import { isSilent, POINTS, type Reaction } from './points';

// ─── Входы ──────────────────────────────────────────────────────────────────

export type Features = {
  id: string;
  kind: string;
  title: string;
  originalTitle: string | null;
  year: number | null;
  genres: string[];
  keywords: string[];
  directors: string[];
  writers: string[];
  cast: string[];
  countries: string[];
  language: string | null;
  runtime: number | null;
  collection: number | null;
  imdbRating: number | null;
  imdbVotes: number | null;
  tmdbRating: number | null;
  tmdbVotes: number | null;
  /** Свой ключ у TMDB: «m123», «t456». */
  tmdb: string | null;
  /** Рекомендации TMDB по порядку, теми же ключами. */
  recs: string[];
};

export type { Reaction } from './points';

export type Mark = {
  userId: string;
  titleId: string;
  rating: number | null;
  watched: boolean;
  want: boolean;
  /** Сказанное явно («зашло») или тихие баллы ленты (`points.ts`). */
  reaction: Reaction | null;
  /** Миллисекунды. */
  reactedAt: number | null;
  shownAt: number | null;
  shows: number;
};

// ─── Признаки ───────────────────────────────────────────────────────────────

export const FEATURE_TYPES = [
  'genre',
  'keyword',
  'director',
  'writer',
  'cast',
  'decade',
  'language',
  'country',
  'format',
  'type',
  'length',
  'collection'
] as const;
export type FeatureType = (typeof FEATURE_TYPES)[number];

/** Сколько весит признак каждого вида — и во вкусе, и в близости. */
export const TYPE_WEIGHT: Record<FeatureType, number> = {
  genre: 1,
  keyword: 0.55,
  director: 1.3,
  writer: 0.7,
  cast: 0.45,
  decade: 0.5,
  language: 0.6,
  country: 0.35,
  format: 0.9,
  type: 1,
  length: 0.25,
  collection: 1.2
};

const MAX_KEYWORDS = 25;
const MAX_CAST = 6;

function formatOf(kind: string): string {
  if (kind === 'series' || kind === 'mini') return 'series';
  if (kind === 'tvmovie') return 'movie';
  return kind;
}

function lengthOf(t: Features): string | null {
  if (!t.runtime) return null;
  if (t.kind === 'series' || t.kind === 'mini') return t.runtime < 35 ? 'episode-short' : 'episode-long';
  if (t.runtime < 90) return 'short';
  if (t.runtime <= 130) return 'mid';
  return 'long';
}

const person = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

function featuresOf(t: Features): [FeatureType, string, string][] {
  // [вид, ключ для сравнения, как показывать]
  const out: [FeatureType, string, string][] = [];
  for (const g of t.genres) out.push(['genre', g, g]);
  for (const k of t.keywords.slice(0, MAX_KEYWORDS)) out.push(['keyword', k.toLowerCase(), k]);
  const directors = t.directors.slice(0, 3);
  for (const d of directors) out.push(['director', person(d), d]);
  for (const w of t.writers.slice(0, 4)) if (!directors.includes(w)) out.push(['writer', person(w), w]);
  for (const a of t.cast.slice(0, MAX_CAST)) out.push(['cast', person(a), a]);
  if (t.year) {
    const decade = String(Math.floor(t.year / 10) * 10);
    out.push(['decade', decade, decade]);
  }
  if (t.language) out.push(['language', t.language, t.language]);
  for (const c of t.countries.slice(0, 2)) out.push(['country', c, c]);
  const format = formatOf(t.kind);
  out.push(['format', format, format]);
  const type = typeOf(t);
  if (type === 'anime' || type === 'cartoon' || type === 'doc') out.push(['type', type, type]);
  const length = lengthOf(t);
  if (length) out.push(['length', length, length]);
  if (t.collection) out.push(['collection', String(t.collection), String(t.collection)]);
  return out;
}

// ─── Каталог ────────────────────────────────────────────────────────────────

export type Catalog = {
  titles: Features[];
  byId: Map<string, number>;
  byTmdb: Map<string, number>;
  /** Признаки тайтла номерами. */
  feats: Int32Array[];
  /** Вид признака по номеру — индекс в `FEATURE_TYPES`. */
  ftype: Uint8Array;
  /** Как показывать признак: «Christopher Nolan», «drama», «JP». */
  flabel: string[];
  /** Сколько тайтлов каталога несут признак. */
  df: Int32Array;
  idf: Float64Array;
  /** Вес признака в близости: вид × IDF, в квадрате — его вклад в скалярное произведение. */
  w2: Float64Array;
  /** Длина вектора тайтла — для косинуса. */
  norm: Float64Array;
  quality: Float64Array;
  pop: Float64Array;
  types: TitleType[];
  /** Сколько признаков каждого вида у тайтла — для нормировки вкуса. */
  typeCount: Uint8Array[];
};

/** Байесовское среднее рейтинга: голосов мало — тянет к середине. */
function bayes(rating: number | null, votes: number | null, mean: number, weight: number): number | null {
  if (rating === null || !votes) return null;
  return (votes * rating + weight * mean) / (votes + weight);
}

export function qualityOf(t: Pick<Features, 'imdbRating' | 'imdbVotes' | 'tmdbRating' | 'tmdbVotes'>): number {
  // IMDb, если голосов хватает: его шкала привычнее всем троим. Иначе TMDB —
  // у него своя середина и меньше голосов, поэтому и сжатие сильнее.
  const imdb = (t.imdbVotes ?? 0) >= 100 ? bayes(t.imdbRating, t.imdbVotes, 6.9, 3000) : null;
  if (imdb !== null) return (imdb - 6.9) / 0.8;
  const tmdb = bayes(t.tmdbRating, t.tmdbVotes, 6.6, 250);
  return tmdb === null ? 0 : (tmdb - 6.6) / 0.8;
}

export function buildCatalog(titles: Features[]): Catalog {
  const ids = new Map<string, number>();
  const ftypeList: number[] = [];
  const flabel: string[] = [];
  const feats: Int32Array[] = [];
  const typeCount: Uint8Array[] = [];

  for (const t of titles) {
    const list: number[] = [];
    const counts = new Uint8Array(FEATURE_TYPES.length);
    for (const [type, key, label] of featuresOf(t)) {
      const ti = FEATURE_TYPES.indexOf(type);
      const name = `${ti}:${key}`;
      let id = ids.get(name);
      if (id === undefined) {
        id = flabel.length;
        ids.set(name, id);
        ftypeList.push(ti);
        flabel.push(label);
      }
      if (!list.includes(id)) {
        list.push(id);
        counts[ti] += 1;
      }
    }
    // По возрастанию: близость двух тайтлов — слияние двух отсортированных списков.
    feats.push(Int32Array.from(list).sort());
    typeCount.push(counts);
  }

  const F = flabel.length;
  const N = titles.length;
  const ftype = Uint8Array.from(ftypeList);
  const df = new Int32Array(F);
  for (const list of feats) for (const f of list) df[f] += 1;
  const idf = new Float64Array(F);
  const w2 = new Float64Array(F);
  for (let f = 0; f < F; f++) {
    idf[f] = Math.log(1 + N / Math.max(1, df[f]));
    const w = TYPE_WEIGHT[FEATURE_TYPES[ftype[f]]] * idf[f];
    w2[f] = w * w;
  }
  const norm = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    let s = 0;
    for (const f of feats[i]) s += w2[f];
    norm[i] = Math.sqrt(s) || 1;
  }

  const quality = new Float64Array(N);
  const pop = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t = titles[i];
    quality[i] = Math.max(-2.5, Math.min(2.5, qualityOf(t)));
    // Голоса IMDb и TMDB в одной шкале: у TMDB их примерно в двадцать раз меньше.
    const votes = Math.max(t.imdbVotes ?? 0, (t.tmdbVotes ?? 0) * 20);
    pop[i] = Math.log10(1 + votes);
  }

  return {
    titles,
    byId: new Map(titles.map((t, i) => [t.id, i])),
    byTmdb: new Map(titles.flatMap((t, i) => (t.tmdb ? [[t.tmdb, i] as const] : []))),
    feats,
    ftype,
    flabel,
    df,
    idf,
    w2,
    norm,
    quality,
    pop,
    types: titles.map((t) => typeOf(t)),
    typeCount
  };
}

/** Косинус двух тайтлов каталога. */
export function similarity(cat: Catalog, a: number, b: number): number {
  const fa = cat.feats[a];
  const fb = cat.feats[b];
  let dot = 0;
  let i = 0;
  let j = 0;
  while (i < fa.length && j < fb.length) {
    if (fa[i] === fb[j]) {
      dot += cat.w2[fa[i]];
      i++;
      j++;
    } else if (fa[i] < fb[j]) i++;
    else j++;
  }
  return dot / (cat.norm[a] * cat.norm[b]);
}

// ─── Вкус человека ──────────────────────────────────────────────────────────

/** Сжатие среднего признака к нулю: признак из одного фильма — не вкус. */
const SHRINK = 3;

export type Signal = { p: number; c: number };

export type Taste = {
  userId: string;
  /** Среднее и разброс оценок, сжатые к 7 ± 1.8, пока оценок мало. */
  mean: number;
  sd: number;
  rated: number;
  /** Тайтл → центрированное «нравится» и насколько этому верить. */
  signal: Map<number, Signal>;
  /** Вклад каждого признака: сжатое среднее «нравится» плюс тягу к нему. */
  feature: Float64Array;
  /** Сколько тайтлов человека вообще с признаком — для профиля и разведки. */
  exposure: Float64Array;
  engaged: number;
};

export type Knobs = {
  /** Вес «тянет ли его к этому вообще» рядом со средним «нравится». */
  affinity: number;
  /** Степень IDF во вкусе: 1 — полный, 0 — без него. */
  idfPower: number;
  /** Тихие баллы во вкусе: сколько оценок они весят у одного признака, самое большее. 0 — без них. */
  silentCap: number;
  /** Какие виды признаков учитывать — для стенда («одни жанры»). */
  only?: readonly FeatureType[];
};

export const DEFAULT_KNOBS: Knobs = { affinity: 0.45, idfPower: 0.5, silentCap: 3 };

/**
 * Тихие баллы тайтла, −1…+1, или `null` — сказано явно или баллов ещё нет.
 * Показы до 1.81 баллов не имеют и вкуса не двигают: времени на карточке тогда
 * не мерили, а чаще всего показывали как раз самое близкое к вкусу — минус за
 * «показали и не тронул» бил бы по любимым жанрам. Их держит только отдых.
 */
export function silentOf(m: Mark): number | null {
  if (m.rating !== null || m.watched || m.want) return null;
  return isSilent(m.reaction) ? POINTS[m.reaction] / 2 : null;
}

/**
 * Обычный исход показа — чуть ниже нуля: мимо пролистывают чаще, чем
 * задерживаются. Баллы считаются от него, поэтому у того, кто смахивает всё
 * подряд, вкус не тонет: значит только то, что смахнули чаще остального.
 */
const SILENT_PRIOR = -0.2;
const SILENT_PRIOR_N = 12;
/** Один показ весит как треть оценки. */
const SILENT_C = 0.3;

/**
 * Метка → сигнал. Оценка — z-оценка по человеку; без оценки — что он
 * сделал: «зашло» и «хочу» — за, «не зашло» — против, «смотрел» — слабое за
 * (выбрал же), «пропустить» — слабое против.
 */
function signalOf(m: Mark, mean: number, sd: number): Signal | null {
  if (m.rating !== null) {
    let p = Math.max(-2.5, Math.min(2.5, (m.rating - mean) / sd));
    if (m.reaction === 'like') p += 0.3;
    return { p, c: 1 };
  }
  if (m.reaction === 'dislike') return { p: -1.2, c: 0.8 };
  if (m.want && m.reaction === 'like') return { p: 1.1, c: 0.8 };
  if (m.want) return { p: 0.8, c: 0.6 };
  if (m.reaction === 'like') return { p: 0.9, c: 0.7 };
  if (m.watched) return { p: 0.3, c: 0.4 };
  if (m.reaction === 'skip') return { p: -0.3, c: 0.3 };
  return null;
}

export function ratingStats(marks: readonly Mark[]): { mean: number; sd: number; rated: number } {
  const ratings = marks.flatMap((m) => (m.rating !== null ? [m.rating] : []));
  const n = ratings.length;
  const sum = ratings.reduce((a, b) => a + b, 0);
  const mean = (sum + 3 * 7) / (n + 3);
  const ss = ratings.reduce((a, r) => a + (r - mean) ** 2, 0);
  const sd = Math.sqrt((ss + 4 * 1.8 ** 2) / (n + 4));
  return { mean, sd: Math.max(0.8, sd), rated: n };
}

export function tasteOf(cat: Catalog, userId: string, marks: readonly Mark[], knobs: Knobs = DEFAULT_KNOBS): Taste {
  const own = marks.filter((m) => m.userId === userId);
  const { mean, sd, rated } = ratingStats(own);
  const F = cat.flabel.length;
  const num = new Float64Array(F);
  const den = new Float64Array(F);
  const exposure = new Float64Array(F);
  const signal = new Map<number, Signal>();
  const silent: { i: number; v: number }[] = [];
  let engaged = 0;

  for (const m of own) {
    const i = cat.byId.get(m.titleId);
    if (i === undefined) continue;
    const s = signalOf(m, mean, sd);
    if (!s) {
      const v = silentOf(m);
      if (v !== null) silent.push({ i, v });
      continue;
    }
    signal.set(i, s);
    const positive = m.rating !== null || m.watched || m.want || m.reaction === 'like';
    if (positive) engaged += 1;
    for (const f of cat.feats[i]) {
      num[f] += s.c * s.p;
      den[f] += s.c;
      if (positive) exposure[f] += 1;
    }
  }

  // Тихие баллы — тем же признакам, но с потолком: сотня молчаливых свайпов
  // не должна перекричать двадцать оценок.
  if (knobs.silentCap > 0 && silent.length > 0) {
    let base = SILENT_PRIOR * SILENT_PRIOR_N;
    for (const s of silent) base += s.v;
    base /= silent.length + SILENT_PRIOR_N;
    const sum = new Float64Array(F);
    const seen = new Float64Array(F);
    for (const s of silent) {
      for (const f of cat.feats[s.i]) {
        sum[f] += s.v - base;
        seen[f] += 1;
      }
    }
    for (let f = 0; f < F; f++) {
      if (seen[f] === 0) continue;
      const c = Math.min(knobs.silentCap, seen[f] * SILENT_C);
      num[f] += (sum[f] / seen[f]) * 2 * c;
      den[f] += c;
    }
  }

  const only = knobs.only ? new Set(knobs.only.map((t) => FEATURE_TYPES.indexOf(t))) : null;
  const N = cat.titles.length;
  const feature = new Float64Array(F);
  for (let f = 0; f < F; f++) {
    if (den[f] === 0 && exposure[f] === 0) continue;
    if (only && !only.has(cat.ftype[f])) continue;
    const pref = num[f] / (den[f] + SHRINK);
    // Подъём: сколько раз признак встретился у человека против того, сколько
    // встретилось бы у случайной выборки каталога того же размера.
    const expected = (engaged * cat.df[f]) / N;
    const lift = Math.max(-1.5, Math.min(2.5, Math.log((exposure[f] + 1) / (expected + 1))));
    feature[f] = (pref + knobs.affinity * lift) * TYPE_WEIGHT[FEATURE_TYPES[cat.ftype[f]]] * cat.idf[f] ** knobs.idfPower;
  }
  return { userId, mean, sd, rated, signal, feature, exposure, engaged };
}

/** Вкус по признакам для одного кандидата: сумма по видам, нормированная корнем числа признаков вида. */
function contentOf(cat: Catalog, feature: Float64Array, i: number): { score: number; top: number } {
  const counts = cat.typeCount[i];
  let score = 0;
  let top = -1;
  let best = 0;
  for (const f of cat.feats[i]) {
    const v = feature[f] / Math.sqrt(counts[cat.ftype[f]] || 1);
    score += v;
    if (v > best) {
      best = v;
      top = f;
    }
  }
  return { score, top };
}

// ─── Согласие вкусов ────────────────────────────────────────────────────────

export type Agreement = { userId: string; corr: number; common: number; weight: number };

/** Насколько двое совпадают: корреляция оценок на общих тайтлах, сжатая по их числу. */
export function agreementOf(a: readonly Mark[], b: readonly Mark[], userId: string): Agreement {
  const theirs = new Map(b.filter((m) => m.rating !== null).map((m) => [m.titleId, m.rating as number]));
  const pairs: [number, number][] = [];
  for (const m of a) {
    if (m.rating === null) continue;
    const r = theirs.get(m.titleId);
    if (r !== undefined) pairs.push([m.rating, r]);
  }
  const n = pairs.length;
  let corr = 0;
  if (n >= 3) {
    const ma = pairs.reduce((s, p) => s + p[0], 0) / n;
    const mb = pairs.reduce((s, p) => s + p[1], 0) / n;
    let sab = 0;
    let saa = 0;
    let sbb = 0;
    for (const [x, y] of pairs) {
      sab += (x - ma) * (y - mb);
      saa += (x - ma) ** 2;
      sbb += (y - mb) ** 2;
    }
    corr = saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
  }
  // Вес — по совпадению: чужая девятка значит столько, насколько ваши вкусы
  // сходятся на общих тайтлах. Пока общих мало, судить не по чему — маленький
  // аванс, а не ноль: «борис поставил 9» без общей истории что-то да значит.
  const known = n / (n + 10);
  const weight = (1 - known) * 0.15 + known * Math.max(0, corr);
  return { userId, corr, common: n, weight };
}

// ─── Рекомендации ───────────────────────────────────────────────────────────

export type Weights = {
  content: number;
  near: number;
  audience: number;
  friends: number;
  quality: number;
  pop: number;
  /** Приоритет «оценили свои, а ты не видел». */
  pool: number;
  /** Этот заход: что человек только что смахнул, а на чём задержался. */
  session: number;
};

export const DEFAULT_WEIGHTS: Weights = {
  content: 1,
  near: 0.3,
  audience: 0.3,
  friends: 0.9,
  quality: 0.6,
  pop: 0.65,
  pool: 0.2,
  session: 2.5
};

export type Reason =
  | { kind: 'friend'; userId: string; rating: number | null; want: boolean }
  | { kind: 'anchor'; titleId: string }
  | { kind: 'audience'; titleId: string }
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

export type Suggestion = { id: string; score: number; reasons: Reason[]; explore?: boolean };

export type RecommendInput = {
  userId: string;
  /** Метки всех троих. */
  marks: readonly Mark[];
  now: number;
  count: number;
  weights?: Weights;
  knobs?: Knobs;
  /** Только такие кандидаты — фильтр мопса («аниме», «до двух часов»). */
  filter?: (t: Features, type: TitleType) => boolean;
  /** Не предлагать: уже стоит в очереди на экране, по порядку. */
  shown?: readonly string[];
  /**
   * Лента, а не разовый список: показанное отдыхает (`restOf`), глубина захода
   * уводит от самого близкого в стороны, соседние карточки не повторяют друг
   * друга через границу пачки.
   */
  feed?: boolean;
  /** Разнообразие и разведка. Стенд меряет и с ними, и без. */
  diversify?: boolean;
  explore?: boolean;
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Сколько «мимо» держит тайтл вне ленты. */
export const SKIP_DAYS = 21;
/** Что считается «только что»: этот вечер. */
const SESSION_MS = 6 * HOUR;
/** За сколько «только что» затухает в e раз. */
const SESSION_DECAY_MS = 2 * HOUR;
/** Сколько последних карточек помнит заход и за сколько из них память слабеет в e раз. */
const SESSION_CARDS = 40;
const SESSION_CARDS_DECAY = 10;
/** Сжатие признака захода: одна карточка — ещё не настроение. */
const SESSION_SHRINK = 3;
/**
 * Жанр и тип весят в настроении сильнее остального: «опять комедия» — то, из-за
 * чего смахивают, а десятилетие и страна — нет. Подобрано стендом: пять быстрых
 * свайпов жанра почти вдвое снижают его долю в следующих двадцати карточках.
 */
const MOOD_GENRE = 2.5;
/** Перерыв дольше — новый заход. */
const VISIT_GAP_MS = 45 * 60_000;
/**
 * Насколько сильно явное «только что» двигает похожее, в долях z-оценки. Разрыв
 * между первой и десятой карточкой — около двух; «не зашло» на очень похожем
 * (0.8) уводит кандидата на десяток мест вниз, «зашло» — поднимает на пару.
 */
const SESSION_DOWN = 2.5;
const SESSION_UP = 0.8;
const MAX_ANCHORS = 40;
const MMR_POOL = 150;
/** Со сколькими прошлыми карточками сравнивается следующая. */
const MMR_RECENT = 8;
/** Ближе этого показанное не повторяется, даже когда больше показать нечего. */
const REPEAT_GAP = 12;

/**
 * Сколько дней тайтл отдыхает после показа. Раньше показанное получало штраф,
 * который за полтора дня почти уходил, и каждый новый заход начинался с тех же
 * карточек, что вчера: половину показов живой ленты составляли повторы.
 */
export function restOf(m: Mark): number {
  if (!m.shownAt && m.reaction !== 'skip') return 0;
  switch (m.reaction) {
    case 'skip':
    case 'pass':
      return SKIP_DAYS;
    case 'pass2':
      return 60;
    case 'seen':
      return 7;
    case 'look':
    case 'look2':
      return 3;
    default:
      // До баллов: сколько раз показали и ничего не вышло.
      return m.shows >= 4 ? 30 : m.shows >= 2 ? 14 : 5;
  }
}

/** Этот заход: карточки подряд, без перерыва дольше `VISIT_GAP_MS`, от старых к новым. */
export function visitOf(own: readonly Mark[], now: number): string[] {
  const list = own.filter((m) => m.shownAt !== null && now - m.shownAt < DAY).sort((a, b) => (b.shownAt as number) - (a.shownAt as number));
  const out: string[] = [];
  let at = now;
  for (const m of list) {
    if (at - (m.shownAt as number) > VISIT_GAP_MS) break;
    at = m.shownAt as number;
    out.push(m.titleId);
  }
  return out.reverse();
}

/** Чем дальше в ленту, тем больше разнообразия: 0 в начале захода, 1 — к сотой карточке. */
const drift = (depth: number) => Math.min(1, Math.max(0, depth - 10) / 90);
/** Доля «чуть в сторону»: первые полтора десятка — только своё, дальше растёт до четверти. */
const exploreRate = (depth: number) => (depth < 14 ? 0 : 0.08 + 0.17 * Math.min(1, (depth - 14) / 100));
/** Сколько разведки должно было пройти к этой глубине: где целая часть растёт — там её место. */
function exploredBy(depth: number): number {
  let sum = 0;
  for (let d = 0; d < depth; d++) sum += exploreRate(d);
  return sum;
}

type Scored = {
  i: number;
  score: number;
  /** Каждый сигнал без веса — для «почему тебе это». */
  z: { content: number; near: number; audience: number; friends: number; quality: number; pool: number };
  topFeature: number;
  anchor: number;
  audienceAnchor: number;
  friend: { userId: string; rating: number | null; want: boolean; p: number } | null;
  /** Отдыхает после показа: в ленту — только когда свежего не осталось. */
  resting: boolean;
  /** Рядом с тем, что человек любит: TMDB советует его к чему-то из любимого. */
  close: boolean;
};

const Z_CLIP = 2.5;

function standardise(values: Float64Array): Float64Array {
  const n = values.length;
  if (n === 0) return values;
  let mean = 0;
  for (const v of values) mean += v;
  mean /= n;
  let ss = 0;
  for (const v of values) ss += (v - mean) ** 2;
  const sd = Math.sqrt(ss / n) || 1;
  const out = new Float64Array(n);
  // Обрезка: один компонент с выбросом (вкус на 3.5σ у пары аниме) решал бы
  // весь счёт, и ни «не зашло», ни остальные сигналы его не перекрывали.
  for (let k = 0; k < n; k++) out[k] = Math.max(-Z_CLIP, Math.min(Z_CLIP, (values[k] - mean) / sd));
  return out;
}

/**
 * Редкий сигнал — в долях сильного, а не z-оценкой. Аудитория и свои молчат о
 * большинстве кандидатов: при почти сплошных нулях разброс крошечный, и любое
 * слабое «что-то есть» z-оценка задирала до потолка наравне с самым сильным.
 */
function graded(values: Float64Array): Float64Array {
  const some = Array.from(values, Math.abs)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  if (some.length === 0) return values;
  const strong = some[Math.min(some.length - 1, Math.floor(some.length * 0.9))] || 1;
  return values.map((v) => Math.max(-GRADED_TOP, Math.min(GRADED_TOP, (v / strong) * GRADED_TOP)));
}
const GRADED_TOP = 2;

type Moment = { i: number; v: number; w: number; said: boolean };

/** Что человек делал только что, от свежего к старому: −1…+1 и насколько это ещё помнится. */
function momentsOf(cat: Catalog, own: Iterable<Mark>, taste: Pick<Taste, 'mean' | 'sd'>, now: number): Moment[] {
  const list: { i: number; v: number; at: number; said: boolean }[] = [];
  for (const m of own) {
    const at = Math.max(m.reactedAt ?? 0, m.shownAt ?? 0);
    if (!at || now - at > SESSION_MS) continue;
    const i = cat.byId.get(m.titleId);
    if (i === undefined) continue;
    const silent = silentOf(m);
    const v =
      silent !== null
        ? silent * 0.8
        : m.reaction === 'dislike'
          ? -1
          : m.reaction === 'like' || m.want
            ? 1
            : m.rating !== null
              ? Math.max(-1, Math.min(1, (m.rating - taste.mean) / taste.sd))
              : m.reaction === 'skip'
                ? -0.6
                : 0.2;
    list.push({ i, v, at, said: silent === null });
  }
  list.sort((a, b) => b.at - a.at);
  return list.slice(0, SESSION_CARDS).map(({ i, v, at, said }, k) => ({ i, v, said, w: Math.exp(-(now - at) / SESSION_DECAY_MS - k / SESSION_CARDS_DECAY) }));
}

/**
 * Настроение захода по признакам: пять комедий смахнул подряд — комедии вниз,
 * на трёх триллерах задержался — триллеры вверх. Вклад признака — по тому,
 * насколько он редкий: почти всё в ленте — кино на английском, и винить в
 * свайпах английский язык нельзя, а комедию можно.
 */
function moodOf(cat: Catalog, moments: readonly Moment[]): Float64Array {
  const F = cat.flabel.length;
  const N = cat.titles.length;
  const num = new Float64Array(F);
  const den = new Float64Array(F);
  for (const e of moments) {
    for (const f of cat.feats[e.i]) {
      num[f] += e.w * e.v;
      den[f] += e.w;
    }
  }
  const out = new Float64Array(F);
  for (let f = 0; f < F; f++) {
    if (den[f] === 0) continue;
    const type = FEATURE_TYPES[cat.ftype[f]];
    const rare = Math.min(3, Math.log(N / cat.df[f]));
    out[f] = (num[f] / (den[f] + SESSION_SHRINK)) * TYPE_WEIGHT[type] * rare * (type === 'genre' || type === 'type' ? MOOD_GENRE : 1);
  }
  return out;
}

/**
 * Все кандидаты с очками, без разнообразия: это и меряет стенд — насколько
 * спрятанные высокие оценки человека оказываются наверху.
 */
export function scoreCandidates(cat: Catalog, input: RecommendInput): { scored: Scored[]; taste: Taste; mood: Float64Array } {
  const weights = input.weights ?? DEFAULT_WEIGHTS;
  const knobs = input.knobs ?? DEFAULT_KNOBS;
  const { userId, marks, now } = input;
  const taste = tasteOf(cat, userId, marks, knobs);
  const own = new Map(marks.filter((m) => m.userId === userId).map((m) => [m.titleId, m]));
  const shown = new Set(input.shown ?? []);

  // Кандидаты: не оценённое, не просмотренное, не «хочу», не «не зашло»,
  // не пропущенное за последние три недели, не стоящее в очереди. В ленте
  // показанное ещё и отдыхает — такое идёт в дело, только когда свежее вышло.
  const candidates: number[] = [];
  const rests: boolean[] = [];
  for (let i = 0; i < cat.titles.length; i++) {
    const t = cat.titles[i];
    const m = own.get(t.id);
    if (m && (m.rating !== null || m.watched || m.want || m.reaction === 'dislike' || m.reaction === 'like')) continue;
    if (shown.has(t.id)) continue;
    if (input.filter && !input.filter(t, cat.types[i])) continue;
    let resting = false;
    if (m) {
      const at = m.reaction === 'skip' ? Math.max(m.reactedAt ?? 0, m.shownAt ?? 0) : (m.shownAt ?? 0);
      const inside = at > 0 && now - at < restOf(m) * DAY;
      if (inside && m.reaction === 'skip') continue;
      resting = inside && Boolean(input.feed);
    }
    candidates.push(i);
    rests.push(resting);
  }

  // Якоря: лучшие и худшие тайтлы человека.
  const entries = [...taste.signal.entries()];
  const positive = entries
    .filter(([, s]) => s.p >= 0.5)
    .sort((a, b) => b[1].p * b[1].c - a[1].p * a[1].c)
    .slice(0, MAX_ANCHORS);
  const negative = entries
    .filter(([, s]) => s.p <= -0.8)
    .sort((a, b) => a[1].p * a[1].c - b[1].p * b[1].c)
    .slice(0, 20);

  // Этот заход — двумя способами. Признаками (`moodOf`) — всё подряд, включая
  // тихие свайпы. И похожестью — только сказанное явно: «не зашло» уводит от
  // похожего сразу, а не с пятого раза. Затухает за пару часов: вечер, когда
  // не хотелось аниме, не отменяет аниме на неделю — для этого есть вкус.
  const moments = momentsOf(cat, own.values(), taste, now);
  const mood = moodOf(cat, moments);
  const said = moments.filter((e) => e.said && Math.abs(e.v) >= 0.2).slice(0, 12);

  // Обратный индекс якорей: признак → (якорь, вес). Близость кандидата ко
  // всем якорям считается одним проходом по его признакам.
  const anchors = [...positive, ...negative];
  const postings = new Map<number, number[]>();
  anchors.forEach(([a], k) => {
    for (const f of cat.feats[a]) {
      let list = postings.get(f);
      if (!list) postings.set(f, (list = []));
      list.push(k);
    }
  });

  // Аудитория TMDB: кого советуют рядом с тем, что зашло (и с тем, что нет).
  const audience = new Float64Array(cat.titles.length);
  const audienceFrom = new Int32Array(cat.titles.length).fill(-1);
  const audienceBest = new Float64Array(cat.titles.length);
  for (const [i, s] of taste.signal) {
    const recs = cat.titles[i].recs;
    if (recs.length === 0 || Math.abs(s.p) < 0.3) continue;
    const sign = s.p > 0 ? 1 : -0.5;
    for (let r = 0; r < recs.length; r++) {
      const j = cat.byTmdb.get(recs[r]);
      if (j === undefined) continue;
      const v = sign * Math.abs(s.p) * s.c * (1 / (1 + r / 5));
      audience[j] += v;
      if (v > audienceBest[j]) {
        audienceBest[j] = v;
        audienceFrom[j] = i;
      }
    }
  }

  // Свои: согласие вкусов и их сигналы по тайтлам.
  const others = [...new Set(marks.map((m) => m.userId))].filter((id) => id !== userId);
  const mine = [...own.values()];
  const friendSignals = new Map<number, { userId: string; p: number; w: number; rating: number | null; want: boolean }[]>();
  for (const other of others) {
    const theirs = marks.filter((m) => m.userId === other);
    const { weight } = agreementOf(mine, theirs, other);
    const stats = ratingStats(theirs);
    for (const m of theirs) {
      const i = cat.byId.get(m.titleId);
      if (i === undefined) continue;
      const s = signalOf(m, stats.mean, stats.sd);
      if (!s) continue;
      let list = friendSignals.get(i);
      if (!list) friendSignals.set(i, (list = []));
      list.push({ userId: other, p: s.p * s.c, w: weight, rating: m.rating, want: m.want && m.rating === null });
    }
  }

  // Холодный старт: пока сигналов мало, вкус и близость весят меньше.
  const warm = Math.min(1, taste.signal.size / 8);

  const n = candidates.length;
  const raw = {
    content: new Float64Array(n),
    near: new Float64Array(n),
    audience: new Float64Array(n),
    friends: new Float64Array(n),
    quality: new Float64Array(n),
    pop: new Float64Array(n)
  };
  const meta: Omit<Scored, 'score' | 'z'>[] = [];
  const dots = new Float64Array(anchors.length);
  const penalty = new Float64Array(n);
  const pool = new Float64Array(n);

  for (let k = 0; k < n; k++) {
    const i = candidates[k];
    const t = cat.titles[i];

    const content = contentOf(cat, taste.feature, i);
    raw.content[k] = content.score;

    dots.fill(0);
    for (const f of cat.feats[i]) {
      const list = postings.get(f);
      if (list) for (const a of list) dots[a] += cat.w2[f];
    }
    // Близость к лучшим — среднее трёх самых близких с весом «насколько
    // зашло»; к худшим — самая близкая.
    const top3 = [0, 0, 0];
    let anchor = -1;
    let anchorBest = 0;
    for (let a = 0; a < positive.length; a++) {
      if (dots[a] === 0) continue;
      const [ai, s] = positive[a];
      const v = (dots[a] / (cat.norm[ai] * cat.norm[i])) * s.p;
      if (v > top3[2]) {
        top3[2] = v;
        top3.sort((x, y) => y - x);
      }
      if (v > anchorBest) {
        anchorBest = v;
        anchor = ai;
      }
    }
    let worst = 0;
    for (let a = positive.length; a < anchors.length; a++) {
      if (dots[a] === 0) continue;
      const [ai, s] = anchors[a];
      worst = Math.max(worst, (dots[a] / (cat.norm[ai] * cat.norm[i])) * -s.p);
    }
    raw.near[k] = (top3[0] + top3[1] + top3[2]) / 3 - 0.6 * worst;

    // Обратная сторона аудитории: в рекомендациях самого кандидата то, что
    // человеку зашло.
    let back = 0;
    for (let r = 0; r < t.recs.length; r++) {
      const j = cat.byTmdb.get(t.recs[r]);
      const s = j === undefined ? undefined : taste.signal.get(j);
      if (s && s.p > 0.3) back += s.p * s.c * (1 / (1 + r / 5));
    }
    const aud = audience[i] + 0.7 * back;
    raw.audience[k] = Math.sign(aud) * Math.log1p(Math.abs(aud));

    let friendBest: Scored['friend'] = null;
    const fs = friendSignals.get(i);
    if (fs) {
      let num = 0;
      let den = 0.3;
      let trust = 0;
      for (const f of fs) {
        num += f.w * f.p;
        den += f.w;
        if (f.p >= 0.3) trust = Math.max(trust, f.w);
        if (f.p > 0.4 && (!friendBest || f.p * f.w > friendBest.p)) {
          friendBest = { userId: f.userId, rating: f.rating, want: f.want, p: f.p * f.w };
        }
      }
      raw.friends[k] = num / den;
      // «Оценили свои» — настолько, насколько вкусы сходятся.
      pool[k] = Math.min(1, trust * 2);
    }

    raw.quality[k] = cat.quality[i];
    raw.pop[k] = cat.pop[i];

    // Показанное раньше и не тронутое. В ленте его держит отдых, здесь —
    // разовым спискам мопса: только что виденное — вниз.
    const m = own.get(t.id);
    if (m?.shownAt && !input.feed) {
      const hours = (now - m.shownAt) / HOUR;
      if (hours < 7 * 24) penalty[k] += 1.2 * Math.exp(-hours / 36) + 0.35 * Math.max(0, m.shows - 1);
    }
    // Своё у самого тайтла: на нём задержались — вернуть охотнее, смахнули — нехотя.
    const silent = m ? silentOf(m) : null;
    if (silent !== null) penalty[k] -= 0.6 * silent;
    if (m?.reaction === 'skip') penalty[k] += 0.6;
    let down = 0;
    let up = 0;
    for (const e of said) {
      const sim = similarity(cat, e.i, i) * e.w;
      if (e.v < 0) down = Math.max(down, sim * -e.v);
      else up = Math.max(up, sim * e.v);
    }
    penalty[k] += SESSION_DOWN * down - SESSION_UP * up;
    if (moments.length > 0) penalty[k] -= weights.session * contentOf(cat, mood, i).score;

    meta.push({ i, topFeature: content.top, anchor, audienceAnchor: audienceFrom[i], friend: friendBest, resting: rests[k], close: raw.audience[k] > 0 });
  }

  const z = {
    content: standardise(raw.content),
    near: standardise(raw.near),
    audience: graded(raw.audience),
    friends: graded(raw.friends),
    quality: standardise(raw.quality),
    pop: standardise(raw.pop)
  };

  const scored: Scored[] = meta.map((mm, k) => ({
    ...mm,
    z: { content: warm * z.content[k], near: warm * z.near[k], audience: z.audience[k], friends: z.friends[k], quality: z.quality[k], pool: pool[k] },
    score:
      weights.content * warm * z.content[k] +
      weights.near * warm * z.near[k] +
      weights.audience * z.audience[k] +
      weights.friends * z.friends[k] +
      weights.quality * z.quality[k] +
      weights.pop * z.pop[k] +
      weights.pool * pool[k] -
      penalty[k]
  }));
  return { scored, taste, mood };
}

/** Насколько что годится в объяснение. Не веса счёта: «похоже на „Начало“» понятнее, чем «кино постарше». */
const WHY = { content: 1, near: 0.8, audience: 0.5, friends: 0.6, quality: 0.35 };

function reasonsOf(cat: Catalog, s: Scored, taste: Taste): Reason[] {
  const why = { content: WHY.content * s.z.content, near: WHY.near * s.z.near, audience: WHY.audience * s.z.audience };
  const out: { r: Reason; w: number }[] = [];
  if (s.friend) out.push({ r: { kind: 'friend', userId: s.friend.userId, rating: s.friend.rating, want: s.friend.want }, w: 0.5 + WHY.friends * s.z.friends + 0.4 * s.z.pool });
  if (s.anchor >= 0 && why.near > 0.2) out.push({ r: { kind: 'anchor', titleId: cat.titles[s.anchor].id }, w: why.near });
  if (s.audienceAnchor >= 0 && why.audience > 0.2 && s.audienceAnchor !== s.anchor) {
    out.push({ r: { kind: 'audience', titleId: cat.titles[s.audienceAnchor].id }, w: why.audience });
  }
  if (s.topFeature >= 0 && why.content > 0.1) {
    const type = FEATURE_TYPES[cat.ftype[s.topFeature]];
    const label = cat.flabel[s.topFeature];
    const r: Reason | null =
      type === 'director' || type === 'writer' || type === 'cast'
        ? { kind: 'person', role: type, name: label }
        : type === 'genre'
          ? { kind: 'genre', genre: label }
          : type === 'keyword'
            ? { kind: 'keyword', word: label }
            : type === 'country'
              ? { kind: 'country', code: label }
              : type === 'language'
                ? { kind: 'language', code: label }
                : type === 'decade'
                  ? { kind: 'decade', decade: Number(label) }
                  : type === 'type'
                    ? { kind: 'type', type: label }
                    : null;
    if (r) out.push({ r, w: why.content });
  }
  const t = cat.titles[s.i];
  if (cat.quality[s.i] > 1) {
    const imdb = (t.imdbVotes ?? 0) >= 100;
    const rating = imdb ? t.imdbRating : t.tmdbRating;
    const votes = imdb ? t.imdbVotes : t.tmdbVotes;
    if (rating && votes) out.push({ r: { kind: 'quality', rating, votes, source: imdb ? 'imdb' : 'tmdb' }, w: WHY.quality * s.z.quality });
  }
  out.sort((a, b) => b.w - a.w);
  const reasons = out.slice(0, 2).map((o) => o.r);
  if (reasons.length === 0) reasons.push(taste.signal.size < 8 ? { kind: 'start' } : { kind: 'genre', genre: t.genres[0] ?? 'drama' });
  return reasons;
}

/**
 * Разовый список — мопсу, критику, стенду: лучшие кандидаты, разведённые MMR,
 * с разведкой каждые восемь карточек и причинами «почему тебе это».
 */
export function recommend(cat: Catalog, input: RecommendInput): Suggestion[] {
  return feedOf(cat, input).list;
}

export type Feed = {
  list: Suggestion[];
  /** Сколько ещё не показанного осталось после этой пачки. */
  fresh: number;
  /** Из них — рядом с тем, что человек любит: по этому видно, пора ли звать новое. */
  close: number;
};

/**
 * Лента. Начинается с самого близкого и чем дальше, тем шире: разнообразие
 * растёт (`drift`), «чуть в сторону» сначала нет вовсе, к сотой карточке — каждая
 * четвёртая. Свежее кончилось — идёт показанное раньше всего, а не «больше нет».
 */
export function feedOf(cat: Catalog, input: RecommendInput): Feed {
  const { scored, taste, mood } = scoreCandidates(cat, input);
  scored.sort((a, b) => b.score - a.score);
  const count = input.count;
  const suggest = (s: Scored): Suggestion => ({ id: cat.titles[s.i].id, score: s.score, reasons: reasonsOf(cat, s, taste) });
  if (input.diversify === false) return { list: scored.slice(0, count).map(suggest), fresh: scored.length, close: 0 };

  const fresh = scored.filter((s) => !s.resting);
  const pool = fresh.slice(0, MMR_POOL);
  const hi = pool[0]?.score ?? 0;
  const lo = pool[pool.length - 1]?.score ?? 0;
  const rel = (s: Scored) => (hi === lo ? 1 : (s.score - lo) / (hi - lo));

  // Что уже стоит перед этой пачкой: показанное в этот заход и очередь на экране.
  const before = input.feed ? visitOf(input.marks.filter((m) => m.userId === input.userId), input.now) : [];
  const line = [...new Set([...before, ...(input.feed ? (input.shown ?? []) : [])])].flatMap((id) => cat.byId.get(id) ?? []);
  const depth = line.length;
  const memory = input.feed ? MMR_RECENT : Infinity;
  const lambda = input.feed ? 0.82 - 0.16 * drift(depth) : 0.72;

  // Похожесть на последние карточки: по столбцу на каждую, старые выпадают.
  const recent: Float64Array[] = [];
  const remember = (i: number) => {
    recent.push(Float64Array.from(pool, (s) => (s.i === i ? 0 : similarity(cat, i, s.i))));
    if (recent.length > memory) recent.shift();
  };
  for (const i of line.slice(-MMR_RECENT)) remember(i);
  const closest = (k: number) => recent.reduce((top, column) => Math.max(top, column[k]), 0);

  const used = new Uint8Array(pool.length);
  const out: Suggestion[] = [];
  const explore = input.explore !== false ? explorePool(cat, fresh, taste, mood) : [];
  let exploreAt = 0;
  const wantsExplore = () => {
    if (!input.feed) return out.length % 8 === 4;
    const at = depth + out.length;
    return Math.floor(exploredBy(at + 1)) > Math.floor(exploredBy(at));
  };
  const take = (i: number) => {
    line.push(i);
    remember(i);
  };

  while (out.length < count) {
    if (wantsExplore()) {
      while (exploreAt < explore.length && line.includes(explore[exploreAt].s.i)) exploreAt++;
      if (exploreAt < explore.length) {
        const e = explore[exploreAt++];
        out.push({ id: cat.titles[e.s.i].id, score: e.s.score, reasons: [{ kind: 'explore', genre: e.genre }], explore: true });
        const k = pool.indexOf(e.s);
        if (k >= 0) used[k] = 1;
        take(e.s.i);
        continue;
      }
    }

    // Франшиза — одна на тридцать карточек; режиссёр — не больше двух на десяток.
    const collections = new Set(line.slice(-30).flatMap((i) => cat.titles[i].collection ?? []));
    const directors = new Map<string, number>();
    for (const i of line.slice(-10)) for (const d of cat.titles[i].directors) directors.set(d, (directors.get(d) ?? 0) + 1);

    let best = -1;
    let bestValue = -Infinity;
    for (let k = 0; k < pool.length; k++) {
      if (used[k]) continue;
      const s = pool[k];
      const t = cat.titles[s.i];
      if (t.collection && collections.has(t.collection)) continue;
      if (t.directors.some((d) => (directors.get(d) ?? 0) >= 2)) continue;
      const value = lambda * rel(s) - (1 - lambda) * closest(k);
      if (value > bestValue) {
        bestValue = value;
        best = k;
      }
    }
    if (best < 0) break;
    used[best] = 1;
    out.push(suggest(pool[best]));
    take(pool[best].i);
  }

  // Свежее вышло — показанное раньше всего, смахнутое — последним. Стоявшее
  // только что не возвращается: повтор через пару карточек хуже конца ленты.
  if (input.feed && out.length < count) {
    const own = new Map(input.marks.filter((m) => m.userId === input.userId).map((m) => [m.titleId, m]));
    const just = new Set(line.slice(-REPEAT_GAP));
    const again = scored
      .filter((s) => s.resting && !just.has(s.i))
      .map((s) => {
        const m = own.get(cat.titles[s.i].id);
        return { s, passed: m && (silentOf(m) ?? 0) < 0 ? 1 : 0, at: m?.shownAt ?? 0 };
      })
      .sort((a, b) => a.passed - b.passed || a.at - b.at);
    for (const { s } of again.slice(0, count - out.length)) out.push(suggest(s));
  }

  const taken = new Set(out.map((s) => s.id));
  const left = fresh.filter((s) => !taken.has(cat.titles[s.i].id));
  return { list: out, fresh: left.length, close: left.filter((s) => s.close).length };
}

/** Меньше такого запаса рядом с любимым — пора звать новое. */
const CLOSE_LOW = 150;
/** Меньше свежего вообще — звать и второй круг: соседей того, что лента советует сама. */
const FRESH_LOW = 150;

/**
 * Кого звать в каталог, чтобы лента не кончалась: номера TMDB, которых у нас
 * ещё нет, от самых близких. Пусто — запаса хватает.
 *
 * Первый круг — соседи любимого: чем больше любимых тайтлов советуют номер и
 * чем выше он у них стоит, тем раньше. На чём задержался — тоже зовёт, но
 * слабее, а соседи нелюбимого вычитаются. Второй круг — соседи лучшего из ещё
 * не показанного: «чуть в сторону», когда рядом с любимым всё уже наше.
 */
export function wantedRefs(cat: Catalog, input: Pick<RecommendInput, 'userId' | 'marks' | 'now'>, limit: number): string[] {
  const { scored, taste } = scoreCandidates(cat, { ...input, count: 0, feed: true });
  const fresh = scored.filter((s) => !s.resting);
  const wanted = new Map<string, number>();
  const invite = (i: number, weight: number) =>
    cat.titles[i].recs.forEach((ref, r) => {
      if (!cat.byTmdb.has(ref)) wanted.set(ref, (wanted.get(ref) ?? 0) + weight / (1 + r / 5));
    });
  const best = () =>
    [...wanted]
      .filter(([, weight]) => weight > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([ref]) => ref);

  if (fresh.filter((s) => s.close).length < CLOSE_LOW) {
    for (const [i, s] of taste.signal) if (s.p > 0.3 || s.p < -0.5) invite(i, (s.p > 0 ? 1 : 0.5) * s.p * s.c);
    for (const m of input.marks) {
      const i = m.userId === input.userId ? cat.byId.get(m.titleId) : undefined;
      const silent = i === undefined ? null : silentOf(m);
      if (i !== undefined && silent !== null && silent > 0) invite(i, 0.4 * silent);
    }
    const near = best();
    if (near.length > 0) return near;
  }
  if (fresh.length >= FRESH_LOW) return [];
  fresh.sort((a, b) => b.score - a.score);
  fresh.slice(0, 60).forEach((s, k) => invite(s.i, 1 - k / 60));
  // Свежего нет совсем — от того, что уже показывали.
  if (fresh.length === 0) scored.sort((a, b) => b.score - a.score).slice(0, 60).forEach((s) => invite(s.i, 0.5));
  return best();
}

/**
 * Разведка: жанры, которые человек почти не смотрит, но которые в каталоге
 * часто идут рядом с его любимыми. Из них — лучшее по качеству. Жанр, который
 * он только что смахивал, на этот заход не соседний.
 */
function explorePool(cat: Catalog, scored: readonly Scored[], taste: Taste, mood: Float64Array): { s: Scored; genre: string }[] {
  if (taste.engaged < 10) return [];
  const genreType = FEATURE_TYPES.indexOf('genre');
  const genres: number[] = [];
  for (let f = 0; f < cat.flabel.length; f++) if (cat.ftype[f] === genreType) genres.push(f);

  const share = (f: number) => taste.exposure[f] / taste.engaged;
  const favourite = genres
    .filter((f) => share(f) >= 0.15)
    .sort((a, b) => taste.feature[b] - taste.feature[a])
    .slice(0, 4);
  if (favourite.length === 0) return [];

  // Совстречаемость жанров в каталоге: P(любимый | этот).
  const together = new Map<number, number>();
  for (const list of cat.feats) {
    const fav = favourite.filter((f) => list.includes(f)).length;
    if (fav === 0) continue;
    for (const f of list) if (cat.ftype[f] === genreType && !favourite.includes(f)) together.set(f, (together.get(f) ?? 0) + 1);
  }
  const adjacent = genres
    .filter((f) => share(f) < 0.08 && cat.df[f] >= 5 && mood[f] > -0.1)
    .map((f) => ({ f, lift: (together.get(f) ?? 0) / cat.df[f] }))
    .filter((g) => g.lift > 0.25)
    .sort((a, b) => b.lift - a.lift)
    .slice(0, 4);
  if (adjacent.length === 0) return [];

  // По каждому соседнему жанру — его лучшее: качество и немного общего счёта,
  // чтобы разведка не уводила в то, что человеку заведомо чужое.
  const key = (s: Scored) => cat.quality[s.i] + 0.3 * s.score;
  const lists = adjacent.map(({ f }) => ({
    genre: cat.flabel[f],
    items: scored.filter((x) => cat.feats[x.i].includes(f)).sort((a, b) => key(b) - key(a))
  }));
  const out: { s: Scored; genre: string }[] = [];
  const seen = new Set<number>();
  for (let round = 0; round < 6; round++) {
    for (const list of lists) {
      const s = list.items.find((x) => !seen.has(x.i));
      if (!s) continue;
      seen.add(s.i);
      out.push({ s, genre: list.genre });
    }
  }
  return out;
}
