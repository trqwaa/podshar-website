/**
 * Профиль вкуса: разбивки всего оценённого — по жанрам, режиссёрам, актёрам,
 * десятилетиям, странам, языкам и типам, распределение оценок, совпадение
 * вкусов с двумя другими.
 *
 * Чистое вычисление над каталогом рекомендателя: те же признаки, что видит
 * лента, — профиль не может рассказывать про вкус одно, а лента делать другое.
 */

import { TYPES, type TitleType } from './genres';
import { agreementOf, ratingStats, type Catalog, type Mark } from './engine';

export type Slice = { key: string; count: number; avg: number | null };

export type TasteStats = {
  rated: number;
  watched: number;
  want: number;
  liked: number;
  /** Средняя оценка, как есть, без сжатия. */
  mean: number | null;
  histogram: number[];
  types: (Slice & { key: TitleType })[];
  genres: Slice[];
  directors: Slice[];
  cast: Slice[];
  decades: Slice[];
  countries: Slice[];
  languages: Slice[];
  /** Темы — ключевые слова TMDB, которые у человека повторяются; сверху — те, что ставит выше своей средней. */
  themes: Slice[];
  agreement: { userId: string; corr: number; common: number }[];
};

type Acc = Map<string, { count: number; sum: number; rated: number }>;

function add(acc: Acc, key: string, rating: number | null) {
  const v = acc.get(key) ?? { count: 0, sum: 0, rated: 0 };
  v.count += 1;
  if (rating !== null) {
    v.sum += rating;
    v.rated += 1;
  }
  acc.set(key, v);
}

const slices = (acc: Acc, min: number, limit: number, by: 'count' | 'key' = 'count'): Slice[] =>
  [...acc.entries()]
    .filter(([, v]) => v.count >= min)
    .map(([key, v]) => ({ key, count: v.count, avg: v.rated ? v.sum / v.rated : null }))
    .sort((a, b) => (by === 'key' ? a.key.localeCompare(b.key) : b.count - a.count || (b.avg ?? 0) - (a.avg ?? 0)))
    .slice(0, limit);

export function tasteStats(cat: Catalog, userId: string, marks: readonly Mark[]): TasteStats {
  const own = marks.filter((m) => m.userId === userId);
  const histogram = new Array(10).fill(0) as number[];
  const genres: Acc = new Map();
  const directors: Acc = new Map();
  const cast: Acc = new Map();
  const decades: Acc = new Map();
  const countries: Acc = new Map();
  const languages: Acc = new Map();
  const types: Acc = new Map();
  const themes: Acc = new Map();
  let rated = 0;
  let sum = 0;

  for (const m of own) {
    if (!m.watched && m.rating === null) continue;
    const i = cat.byId.get(m.titleId);
    if (i === undefined) continue;
    const t = cat.titles[i];
    const r = m.rating;
    if (r !== null) {
      histogram[Math.min(9, Math.max(0, Math.round(r) - 1))] += 1;
      rated += 1;
      sum += r;
    }
    for (const g of t.genres) add(genres, g, r);
    for (const d of t.directors.slice(0, 2)) add(directors, d, r);
    for (const a of t.cast.slice(0, 5)) add(cast, a, r);
    if (t.year) add(decades, String(Math.floor(t.year / 10) * 10), r);
    for (const c of t.countries.slice(0, 1)) add(countries, c, r);
    if (t.language) add(languages, t.language, r);
    add(types, cat.types[i], r);
    for (const k of t.keywords.slice(0, 15)) add(themes, k, r);
  }

  const others = [...new Set(marks.map((m) => m.userId))].filter((id) => id !== userId);
  return {
    rated,
    watched: own.filter((m) => m.watched || m.rating !== null).length,
    want: own.filter((m) => m.want && !m.watched).length,
    liked: own.filter((m) => m.reaction === 'like' && !m.watched).length,
    mean: rated ? sum / rated : null,
    histogram,
    types: TYPES.map((type) => {
      const v = types.get(type);
      return { key: type, count: v?.count ?? 0, avg: v?.rated ? v.sum / v.rated : null };
    }).filter((s) => s.count > 0),
    genres: slices(genres, 1, 12),
    directors: slices(directors, 2, 8),
    cast: slices(cast, 2, 8),
    decades: slices(decades, 1, 12, 'key'),
    countries: slices(countries, 1, 8),
    languages: slices(languages, 1, 6),
    // Тема из двух фильмов — уже повтор; общие слова вроде «based on novel» TMDB
    // ставит всем, поэтому сортировка — по средней оценке, а не по числу.
    themes: [...themes.entries()]
      .filter(([, v]) => v.count >= 2 && v.rated > 0)
      .map(([key, v]) => ({ key, count: v.count, avg: v.sum / v.rated }))
      .sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0) || b.count - a.count)
      .slice(0, 12),
    agreement: others
      .map((other) => agreementOf(own, marks.filter((m) => m.userId === other), other))
      .map(({ userId: id, corr, common }) => ({ userId: id, corr, common }))
  };
}

/** Насколько оценка выше своей средней — для «тянет / не тянет» в профиле. */
export function tilt(avg: number | null, marks: readonly Mark[]): number | null {
  if (avg === null) return null;
  const { mean } = ratingStats(marks);
  return avg - mean;
}
