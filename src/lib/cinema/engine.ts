/**
 * Рекомендатель кино: чистое вычисление, без базы, сети и модели.
 *
 * Лента зовёт его на каждое действие, мопс-киношник — инструментом, стенд
 * (`scripts/cinema-bench.ts`) — тысячами прогонов с подрезанными оценками.
 * Поэтому здесь ни одного импорта с сервера: на входе каталог признаков и
 * метки троих, на выходе — список с причинами.
 *
 * Сигналы, из которых складывается оценка кандидата (каждый нормируется по
 * всем кандидатам — z-оценкой, — чтобы веса ниже значили одно и то же):
 *
 *   content   вкус по признакам: жанры, слова, режиссёры, сценаристы, актёры,
 *             десятилетие, язык, страна, формат, тип, длина, франшиза. Оценки
 *             центрированы по среднему человека и делены на его разброс;
 *             вклад признака — сжатое к нулю среднее (`SHRINK`) плюс «тянет ли
 *             его к этому вообще» (подъём над ожидаемой долей в каталоге).
 *             Частый признак весит меньше редкого (IDF): драма есть почти у
 *             всех и почти ничего не значит.
 *   near      близость к лучшим тайтлам человека (косинус по тем же
 *             признакам) минус близость к худшим.
 *   audience  рекомендации TMDB по поведению его зрителей: «кто любит X,
 *             смотрит Y» — у троих своей статистики мало, у TMDB её миллионы.
 *   friends   оценки двух других с весом по тому, насколько ваши вкусы
 *             совпадают на общих тайтлах (корреляция, сжатая по их числу).
 *   quality   рейтинг IMDb или TMDB, сжатый по числу голосов (байесовское
 *             среднее): 9.1 по сорока голосам — не 9.1.
 *   pop       сколько голосов вообще: известное смотрят чаще.
 *
 * Сверху штрафы — за недавно показанное и за похожее на то, что только что не
 * зашло, — и разнообразие (MMR): не двадцать Ноланов подряд. Каждый восьмой
 * слот — разведка: хорошее из соседнего жанра, который человек почти не
 * смотрит. Веса подобраны стендом, цифры — в `docs/CINEMA.md`.
 */

import { typeOf, type TitleType } from './genres';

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

export type Reaction = 'like' | 'dislike' | 'skip';

export type Mark = {
  userId: string;
  titleId: string;
  rating: number | null;
  watched: boolean;
  want: boolean;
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
  /** Какие виды признаков учитывать — для стенда («одни жанры»). */
  only?: readonly FeatureType[];
};

export const DEFAULT_KNOBS: Knobs = { affinity: 0.35, idfPower: 0.5 };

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
  let engaged = 0;

  for (const m of own) {
    const i = cat.byId.get(m.titleId);
    if (i === undefined) continue;
    const s = signalOf(m, mean, sd);
    if (!s) continue;
    signal.set(i, s);
    const positive = m.rating !== null || m.watched || m.want || m.reaction === 'like';
    if (positive) engaged += 1;
    for (const f of cat.feats[i]) {
      num[f] += s.c * s.p;
      den[f] += s.c;
      if (positive) exposure[f] += 1;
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
function contentOf(cat: Catalog, taste: Taste, i: number): { score: number; top: number } {
  const counts = cat.typeCount[i];
  let score = 0;
  let top = -1;
  let best = 0;
  for (const f of cat.feats[i]) {
    const v = taste.feature[f] / Math.sqrt(counts[cat.ftype[f]] || 1);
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
};

export const DEFAULT_WEIGHTS: Weights = {
  content: 1,
  near: 0.8,
  audience: 0.7,
  friends: 0.6,
  quality: 0.35,
  pop: 0.25,
  pool: 0.4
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
  /** Уже показанные в этот заход: не повторять. */
  shown?: readonly string[];
  /** Разнообразие и разведка. Стенд меряет и с ними, и без. */
  diversify?: boolean;
  explore?: boolean;
};

const DAY = 86_400_000;
/** Сколько «пропустить» держит тайтл вне ленты. */
const SKIP_DAYS = 21;
/** Что считается «только что» для штрафа за похожее на отвергнутое. */
const SESSION_MS = 6 * 3_600_000;
/** За сколько «только что» затухает в e раз. */
const SESSION_DECAY_MS = 2 * 3_600_000;
const MAX_SESSION = 12;
/**
 * Насколько сильно «только что» двигает ленту, в долях z-оценки. Разрыв между
 * первой и десятой карточкой — около двух; «не зашло» на очень похожем (0.8)
 * уводит кандидата на десяток мест вниз, «зашло» — поднимает на пару.
 */
const SESSION_DOWN = 2.5;
const SESSION_UP = 0.8;
const MAX_ANCHORS = 40;
const MMR_POOL = 150;
const MMR_LAMBDA = 0.72;
/** Каждый восьмой слот — разведка (12.5 %). */
const EXPLORE_EVERY = 8;

type Scored = {
  i: number;
  score: number;
  parts: { content: number; near: number; audience: number; friends: number; quality: number; pool: number };
  topFeature: number;
  anchor: number;
  audienceAnchor: number;
  friend: { userId: string; rating: number | null; want: boolean; p: number } | null;
};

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

const Z_CLIP = 2.5;

/**
 * Все кандидаты с очками, без разнообразия: это и меряет стенд — насколько
 * спрятанные высокие оценки человека оказываются наверху.
 */
export function scoreCandidates(cat: Catalog, input: RecommendInput): { scored: Scored[]; taste: Taste } {
  const weights = input.weights ?? DEFAULT_WEIGHTS;
  const knobs = input.knobs ?? DEFAULT_KNOBS;
  const { userId, marks, now } = input;
  const taste = tasteOf(cat, userId, marks, knobs);
  const own = new Map(marks.filter((m) => m.userId === userId).map((m) => [m.titleId, m]));
  const shown = new Set(input.shown ?? []);

  // Кандидаты: не оценённое, не просмотренное, не «хочу», не «не зашло»,
  // не пропущенное за последние три недели, не показанное в этот заход.
  const candidates: number[] = [];
  for (let i = 0; i < cat.titles.length; i++) {
    const t = cat.titles[i];
    const m = own.get(t.id);
    if (m && (m.rating !== null || m.watched || m.want || m.reaction === 'dislike' || m.reaction === 'like')) continue;
    if (m?.reaction === 'skip' && m.reactedAt !== null && now - m.reactedAt < SKIP_DAYS * DAY) continue;
    if (shown.has(t.id)) continue;
    if (input.filter && !input.filter(t, cat.types[i])) continue;
    candidates.push(i);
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
  // Этот заход: что человек только что сделал в ленте. «Не зашло» уводит
  // следующие карточки от похожего, «зашло» и «хочу» — чуть тянут к нему,
  // «мимо» — слегка от. Затухает за пару часов: вечер, когда не хотелось
  // аниме, не отменяет аниме на неделю — для этого есть вкус по признакам.
  const session: { i: number; w: number; sign: number }[] = [];
  for (const m of own.values()) {
    const at = m.reactedAt ?? m.shownAt;
    if (!at || now - at > SESSION_MS) continue;
    const i = cat.byId.get(m.titleId);
    if (i === undefined) continue;
    const sign =
      m.reaction === 'dislike'
        ? -1
        : m.reaction === 'skip'
          ? -0.25
          : m.reaction === 'like' || m.want
            ? 1
            : m.rating !== null
              ? Math.max(-1, Math.min(1, (m.rating - taste.mean) / taste.sd))
              : 0;
    if (Math.abs(sign) < 0.2) continue;
    session.push({ i, w: Math.exp(-(now - at) / SESSION_DECAY_MS), sign });
  }
  session.sort((a, b) => b.w - a.w);
  session.splice(MAX_SESSION);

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
  const meta: Omit<Scored, 'score' | 'parts'>[] = [];
  const dots = new Float64Array(anchors.length);
  const penalty = new Float64Array(n);
  const pool = new Float64Array(n);

  for (let k = 0; k < n; k++) {
    const i = candidates[k];
    const t = cat.titles[i];

    const content = contentOf(cat, taste, i);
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
      for (const f of fs) {
        num += f.w * f.p;
        den += f.w;
        if (f.p > 0.4 && (!friendBest || f.p * f.w > friendBest.p)) {
          friendBest = { userId: f.userId, rating: f.rating, want: f.want, p: f.p * f.w };
        }
      }
      raw.friends[k] = num / den;
      if (fs.some((f) => f.p >= 0.3)) pool[k] = 1;
    }

    raw.quality[k] = cat.quality[i];
    raw.pop[k] = cat.pop[i];

    // Штрафы: показанное недавно и не тронутое, похожее на то, что только
    // что не зашло или было пропущено.
    const m = own.get(t.id);
    if (m?.shownAt) {
      const hours = (now - m.shownAt) / 3_600_000;
      if (hours < 7 * 24) penalty[k] += 1.2 * Math.exp(-hours / 36) + 0.35 * Math.max(0, m.shows - 1);
    }
    if (m?.reaction === 'skip') penalty[k] += 0.6;
    let down = 0;
    let up = 0;
    for (const e of session) {
      const sim = similarity(cat, e.i, i) * e.w;
      if (e.sign < 0) down = Math.max(down, sim * -e.sign);
      else up = Math.max(up, sim * e.sign);
    }
    penalty[k] += SESSION_DOWN * down - SESSION_UP * up;

    meta.push({ i, topFeature: content.top, anchor, audienceAnchor: audienceFrom[i], friend: friendBest });
  }

  const z = {
    content: standardise(raw.content),
    near: standardise(raw.near),
    audience: standardise(raw.audience),
    friends: standardise(raw.friends),
    quality: standardise(raw.quality),
    pop: standardise(raw.pop)
  };

  const scored: Scored[] = meta.map((mm, k) => {
    const parts = {
      content: weights.content * warm * z.content[k],
      near: weights.near * warm * z.near[k],
      audience: weights.audience * z.audience[k],
      friends: weights.friends * z.friends[k],
      quality: weights.quality * z.quality[k] + weights.pop * z.pop[k],
      pool: weights.pool * pool[k]
    };
    const score = parts.content + parts.near + parts.audience + parts.friends + parts.quality + parts.pool - penalty[k];
    return { ...mm, score, parts };
  });
  return { scored, taste };
}

function reasonsOf(cat: Catalog, s: Scored, taste: Taste): Reason[] {
  const out: { r: Reason; w: number }[] = [];
  if (s.friend) out.push({ r: { kind: 'friend', userId: s.friend.userId, rating: s.friend.rating, want: s.friend.want }, w: 0.5 + s.parts.friends + s.parts.pool });
  if (s.anchor >= 0 && s.parts.near > 0.2) out.push({ r: { kind: 'anchor', titleId: cat.titles[s.anchor].id }, w: s.parts.near });
  if (s.audienceAnchor >= 0 && s.parts.audience > 0.2 && s.audienceAnchor !== s.anchor) {
    out.push({ r: { kind: 'audience', titleId: cat.titles[s.audienceAnchor].id }, w: s.parts.audience });
  }
  if (s.topFeature >= 0 && s.parts.content > 0.1) {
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
    if (r) out.push({ r, w: s.parts.content });
  }
  const t = cat.titles[s.i];
  if (cat.quality[s.i] > 1) {
    const imdb = (t.imdbVotes ?? 0) >= 100;
    const rating = imdb ? t.imdbRating : t.tmdbRating;
    const votes = imdb ? t.imdbVotes : t.tmdbVotes;
    if (rating && votes) out.push({ r: { kind: 'quality', rating, votes, source: imdb ? 'imdb' : 'tmdb' }, w: s.parts.quality });
  }
  out.sort((a, b) => b.w - a.w);
  const reasons = out.slice(0, 2).map((o) => o.r);
  if (reasons.length === 0) reasons.push(taste.signal.size < 8 ? { kind: 'start' } : { kind: 'genre', genre: t.genres[0] ?? 'drama' });
  return reasons;
}

/**
 * Лента: лучшие кандидаты, разведённые MMR, с разведкой каждые восемь
 * карточек и причинами «почему тебе это».
 */
export function recommend(cat: Catalog, input: RecommendInput): Suggestion[] {
  const { scored, taste } = scoreCandidates(cat, input);
  scored.sort((a, b) => b.score - a.score);
  const count = input.count;
  if (input.diversify === false) {
    return scored.slice(0, count).map((s) => ({ id: cat.titles[s.i].id, score: s.score, reasons: reasonsOf(cat, s, taste) }));
  }

  const pool = scored.slice(0, MMR_POOL);
  if (pool.length === 0) return [];
  const hi = pool[0].score;
  const lo = pool[pool.length - 1].score;
  const rel = (s: Scored) => (hi === lo ? 1 : (s.score - lo) / (hi - lo));

  const picked: Scored[] = [];
  const closest = new Float64Array(pool.length);
  const used = new Uint8Array(pool.length);
  const directorsSeen = new Map<string, number>();
  const collections = new Set<number>();

  const explore = input.explore !== false ? explorePool(cat, scored, taste) : [];
  let exploreAt = 0;
  const out: Suggestion[] = [];

  while (out.length < count) {
    // Разведка — на пятом месте каждых восьми, если есть что разведать.
    if (out.length % EXPLORE_EVERY === 4 && exploreAt < explore.length) {
      const e = explore[exploreAt++];
      if (!out.some((p) => p.id === cat.titles[e.s.i].id)) {
        out.push({ id: cat.titles[e.s.i].id, score: e.s.score, reasons: [{ kind: 'explore', genre: e.genre }], explore: true });
        const k = pool.indexOf(e.s);
        if (k >= 0) used[k] = 1;
        continue;
      }
    }

    let best = -1;
    let bestValue = -Infinity;
    for (let k = 0; k < pool.length; k++) {
      if (used[k]) continue;
      const s = pool[k];
      const t = cat.titles[s.i];
      // Франшиза — одна на ленту подряд; режиссёр — не больше двух на десяток.
      if (t.collection && collections.has(t.collection)) continue;
      if (t.directors.some((d) => (directorsSeen.get(d) ?? 0) >= 2)) continue;
      const value = MMR_LAMBDA * rel(s) - (1 - MMR_LAMBDA) * closest[k];
      if (value > bestValue) {
        bestValue = value;
        best = k;
      }
    }
    if (best < 0) break;
    used[best] = 1;
    const s = pool[best];
    const t = cat.titles[s.i];
    picked.push(s);
    if (t.collection) collections.add(t.collection);
    for (const d of t.directors) directorsSeen.set(d, (directorsSeen.get(d) ?? 0) + 1);
    if (picked.length % 10 === 0) directorsSeen.clear();
    for (let k = 0; k < pool.length; k++) {
      if (!used[k]) closest[k] = Math.max(closest[k], similarity(cat, s.i, pool[k].i));
    }
    out.push({ id: t.id, score: s.score, reasons: reasonsOf(cat, s, taste) });
  }
  return out;
}

/**
 * Разведка: жанры, которые человек почти не смотрит, но которые в каталоге
 * часто идут рядом с его любимыми. Из них — лучшее по качеству.
 */
function explorePool(cat: Catalog, scored: Scored[], taste: Taste): { s: Scored; genre: string }[] {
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
    .filter((f) => share(f) < 0.08 && cat.df[f] >= 5)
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
