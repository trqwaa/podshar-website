/**
 * Стенд рекомендаций кино: прячет часть оценок человека и смотрит, попадают
 * ли спрятанные высокие оценки в топ-10 ленты.
 *
 * Метрики — на каждого, у кого не меньше двадцати оценок, пять разбиений по
 * 20 %, среднее:
 *   HR@10      доля разбиений, где хоть одна спрятанная высокая оценка в топ-10;
 *   Recall@10  сколько спрятанных высоких попало в топ-10, из min(10, всех);
 *   NDCG@10    то же с весом по месту — первое место дороже десятого.
 * «Высокая» — не ниже max(7, среднее человека + пол-разброса).
 *
 * Сравнивается с простыми базовыми — популярность, качество, одни жанры — и по
 * шагам: вкус по признакам, + близость, + аудитория TMDB, + свои, всё вместе,
 * всё вместе с разнообразием и разведкой (их цена в точности).
 *
 * Данные — из базы (`DATABASE_URL`, только localhost) или из снимка:
 *   npx tsx scripts/cinema-bench.ts --dump <файл.json>   снять базу в файл
 *   npx tsx scripts/cinema-bench.ts --from <файл.json>   мерить по снимку
 *   npx tsx scripts/cinema-bench.ts --explain <хендл>     топ ленты с разложением
 *   npx tsx scripts/cinema-bench.ts --from <файл> --tune  подбор весов покоординатно
 *
 * Подбор весов — спуском по одной ручке за раз (три значения на ручку, два
 * круга), а не перебором: людей трое, и полный перебор нашёл бы шум. Новые
 * веса брать, только если выигрыш заметный (больше 0.02 NDCG) и есть у
 * каждого из троих, а не у одного.
 *
 * Снимки и отчёты по живым выгрузкам троих — только в scratchpad сессии, не в
 * репозиторий: он публичный.
 */

import { readFileSync, writeFileSync } from 'node:fs';

import { PrismaClient } from '@prisma/client';

import {
  DEFAULT_KNOBS,
  DEFAULT_WEIGHTS,
  buildCatalog,
  qualityOf,
  ratingStats,
  recommend,
  scoreCandidates,
  type Catalog,
  type Features,
  type Knobs,
  type Mark,
  type Weights
} from '../src/lib/cinema/engine';

type Snapshot = { titles: Features[]; marks: Mark[]; members: { id: string; handle: string }[] };

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

async function fromDatabase(): Promise<Snapshot> {
  const url = process.env.DATABASE_URL ?? '';
  if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) {
    console.error('refusing: DATABASE_URL does not point at a database on this machine');
    process.exit(1);
  }
  const prisma = new PrismaClient();
  try {
    const rows = await prisma.cinemaTitle.findMany({
      select: {
        id: true, kind: true, title: true, originalTitle: true, year: true, genres: true, keywords: true, directors: true,
        writers: true, cast: true, countries: true, language: true, runtime: true, collection: true, imdbRating: true,
        imdbVotes: true, tmdbRating: true, tmdbVotes: true, tmdbKind: true, tmdbId: true, recs: true
      }
    });
    const marks = await prisma.cinemaMark.findMany();
    const members = await prisma.user.findMany({ select: { id: true, handle: true } });
    return {
      titles: rows.map(({ tmdbKind, tmdbId, ...t }) => ({ ...t, tmdb: tmdbKind && tmdbId ? `${tmdbKind === 'movie' ? 'm' : 't'}${tmdbId}` : null })),
      marks: marks.map((m) => ({
        userId: m.userId,
        titleId: m.titleId,
        rating: m.rating,
        watched: m.watched,
        want: m.want,
        reaction: (m.reaction as Mark['reaction']) ?? null,
        reactedAt: m.reactedAt?.getTime() ?? null,
        shownAt: m.shownAt?.getTime() ?? null,
        shows: m.shows
      })),
      members
    };
  } finally {
    await prisma.$disconnect();
  }
}

// ─── Методы ─────────────────────────────────────────────────────────────────

type Ranker = (cat: Catalog, userId: string, marks: Mark[], now: number) => string[];

const ZERO: Weights = { content: 0, near: 0, audience: 0, friends: 0, quality: 0, pop: 0, pool: 0 };

const engine =
  (weights: Weights, knobs: Knobs = DEFAULT_KNOBS): Ranker =>
  (cat, userId, marks, now) => {
    const { scored } = scoreCandidates(cat, { userId, marks, now, count: 0, weights, knobs });
    return scored.sort((a, b) => b.score - a.score).map((s) => cat.titles[s.i].id);
  };

const unseen = (cat: Catalog, userId: string, marks: Mark[]) => {
  const own = new Set(marks.filter((m) => m.userId === userId).map((m) => m.titleId));
  return cat.titles.filter((t) => !own.has(t.id));
};

const METHODS: Record<string, Ranker> = {
  'популярность': (cat, userId, marks) =>
    unseen(cat, userId, marks)
      .sort((a, b) => Math.max(b.imdbVotes ?? 0, (b.tmdbVotes ?? 0) * 20) - Math.max(a.imdbVotes ?? 0, (a.tmdbVotes ?? 0) * 20))
      .map((t) => t.id),
  'качество (рейтинг, сжатый по голосам)': (cat, userId, marks) =>
    unseen(cat, userId, marks)
      .sort((a, b) => qualityOf(b) - qualityOf(a))
      .map((t) => t.id),
  'одни жанры': engine({ ...ZERO, content: 1 }, { ...DEFAULT_KNOBS, only: ['genre'] }),
  'вкус по признакам': engine({ ...ZERO, content: 1 }),
  '+ близость к лучшему': engine({ ...ZERO, content: 1, near: DEFAULT_WEIGHTS.near }),
  '+ аудитория TMDB': engine({ ...ZERO, content: 1, near: DEFAULT_WEIGHTS.near, audience: DEFAULT_WEIGHTS.audience }),
  '+ свои': engine({ ...DEFAULT_WEIGHTS, quality: 0, pop: 0, pool: 0 }),
  'всё вместе (лента без разнообразия)': engine(DEFAULT_WEIGHTS),
  'лента: + MMR и разведка': (cat, userId, marks, now) =>
    recommend(cat, { userId, marks, now, count: 10, diversify: true, explore: true }).map((p) => p.id)
};

// ─── Прогон ─────────────────────────────────────────────────────────────────

/** Повторяемый генератор: одни и те же разбиения на каждом прогоне. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

type Score = { hr: number; recall: number; ndcg: number; n: number };

function evaluate(snapshot: Snapshot, method: Ranker, folds = 5): { all: Score; perUser: Map<string, Score> } {
  const cat = buildCatalog(snapshot.titles);
  // «Сейчас» — через месяц после последней метки: штрафы «только что» и
  // «недавно показанное» на стенде не должны мешать вкусу.
  const now = Math.max(0, ...snapshot.marks.map((m) => Math.max(m.reactedAt ?? 0, m.shownAt ?? 0))) + 30 * 86_400_000;
  const perUser = new Map<string, Score>();
  const all: Score = { hr: 0, recall: 0, ndcg: 0, n: 0 };

  for (const member of snapshot.members) {
    const own = snapshot.marks.filter((m) => m.userId === member.id && m.rating !== null);
    if (own.length < 20) continue;
    const random = rng(42);
    const order = own.map((m) => ({ m, k: random() })).sort((a, b) => a.k - b.k).map((x) => x.m);
    const score: Score = { hr: 0, recall: 0, ndcg: 0, n: 0 };
    for (let f = 0; f < folds; f++) {
      const hidden = order.filter((_, k) => k % folds === f);
      const hiddenIds = new Set(hidden.map((m) => m.titleId));
      const marks = snapshot.marks.filter((m) => !(m.userId === member.id && hiddenIds.has(m.titleId)));
      const stats = ratingStats(marks.filter((m) => m.userId === member.id));
      const bar = Math.max(7, stats.mean + 0.5 * stats.sd);
      const relevant = new Set(hidden.filter((m) => (m.rating as number) >= bar).map((m) => m.titleId));
      if (relevant.size === 0) continue;
      const top = method(cat, member.id, marks, now).slice(0, 10);
      const hits = top.map((id) => relevant.has(id));
      const dcg = hits.reduce((s, h, k) => s + (h ? 1 / Math.log2(k + 2) : 0), 0);
      const ideal = Array.from({ length: Math.min(10, relevant.size) }, (_, k) => 1 / Math.log2(k + 2)).reduce((a, b) => a + b, 0);
      score.hr += hits.some(Boolean) ? 1 : 0;
      score.recall += hits.filter(Boolean).length / Math.min(10, relevant.size);
      score.ndcg += dcg / ideal;
      score.n += 1;
    }
    if (score.n === 0) continue;
    perUser.set(member.handle, { hr: score.hr / score.n, recall: score.recall / score.n, ndcg: score.ndcg / score.n, n: score.n });
    all.hr += score.hr;
    all.recall += score.recall;
    all.ndcg += score.ndcg;
    all.n += score.n;
  }
  return { all: all.n ? { hr: all.hr / all.n, recall: all.recall / all.n, ndcg: all.ndcg / all.n, n: all.n } : all, perUser };
}

type Setting = { weights: Weights; knobs: Knobs };

function tune(snapshot: Snapshot) {
  const ndcg = (setting: Setting) => evaluate(snapshot, engine(setting.weights, setting.knobs));
  let best: Setting = { weights: { ...DEFAULT_WEIGHTS }, knobs: { ...DEFAULT_KNOBS } };
  const start = ndcg(best);
  let score = start.all.ndcg;
  console.log(`start: NDCG ${score.toFixed(3)} — ${[...start.perUser.entries()].map(([h, s]) => `${h} ${s.ndcg.toFixed(2)}`).join(', ')}`);
  const knobs: { name: string; get: (s: Setting) => number; set: (s: Setting, v: number) => Setting; factors: number[] }[] = [
    ...(['content', 'near', 'audience', 'friends', 'quality', 'pop', 'pool'] as const).map((key) => ({
      name: key,
      get: (s: Setting) => s.weights[key],
      set: (s: Setting, v: number) => ({ ...s, weights: { ...s.weights, [key]: v } }),
      factors: [0.5, 1.5]
    })),
    { name: 'affinity', get: (s) => s.knobs.affinity, set: (s, v) => ({ ...s, knobs: { ...s.knobs, affinity: v } }), factors: [0.5, 2] },
    { name: 'idfPower', get: (s) => s.knobs.idfPower, set: (s, v) => ({ ...s, knobs: { ...s.knobs, idfPower: v } }), factors: [0.5, 1.6] }
  ];
  for (let round = 0; round < 2; round++) {
    for (const knob of knobs) {
      const base = knob.get(best);
      for (const f of knob.factors) {
        const value = base === 0 ? f - 0.5 : +(base * f).toFixed(3);
        const candidate = knob.set(best, value);
        const r = ndcg(candidate);
        if (r.all.ndcg > score + 0.002) {
          score = r.all.ndcg;
          best = candidate;
          console.log(`  ${knob.name} ${base} → ${value}: NDCG ${score.toFixed(3)} — ${[...r.perUser.entries()].map(([h, s]) => `${h} ${s.ndcg.toFixed(2)}`).join(', ')}`);
        }
      }
    }
  }
  console.log(`best: NDCG ${score.toFixed(3)} (was ${start.all.ndcg.toFixed(3)})`);
  console.log(JSON.stringify(best));
}

function explain(snapshot: Snapshot, handle: string) {
  const cat = buildCatalog(snapshot.titles);
  const member = snapshot.members.find((m) => m.handle === handle);
  if (!member) throw new Error(`no member ${handle}`);
  const now = Date.now();
  const { scored } = scoreCandidates(cat, { userId: member.id, marks: snapshot.marks, now, count: 0 });
  scored.sort((a, b) => b.score - a.score);
  const f = (n: number) => n.toFixed(2).padStart(6);
  console.log(`${'title'.padEnd(42)} score content  near  aud friends  qual  pool`);
  for (const s of scored.slice(0, 15)) {
    const p = s.parts;
    console.log(`${cat.titles[s.i].title.slice(0, 41).padEnd(42)}${f(s.score)}${f(p.content)}${f(p.near)}${f(p.audience)}${f(p.friends)}${f(p.quality)}${f(p.pool)}`);
  }
}

async function main() {
  const dump = flag('--dump');
  const from = flag('--from');
  const snapshot: Snapshot = from ? JSON.parse(readFileSync(from, 'utf8')) : await fromDatabase();
  if (dump) {
    writeFileSync(dump, JSON.stringify(snapshot));
    console.log(`snapshot: ${snapshot.titles.length} titles, ${snapshot.marks.length} marks → ${dump}`);
    return;
  }
  if (args.includes('--tune')) {
    tune(snapshot);
    return;
  }
  const who = flag('--explain');
  if (who) {
    explain(snapshot, who);
    return;
  }

  const rated = snapshot.marks.filter((m) => m.rating !== null).length;
  const enriched = snapshot.titles.filter((t) => t.tmdb).length;
  const lines = [
    `каталог: ${snapshot.titles.length} тайтлов (из TMDB ${enriched}), оценок: ${rated}, людей: ${snapshot.members.length}`,
    '',
    '| метод | HR@10 | Recall@10 | NDCG@10 |',
    '|---|---|---|---|'
  ];
  const per: string[] = [];
  for (const [name, method] of Object.entries(METHODS)) {
    const t0 = performance.now();
    const { all, perUser } = evaluate(snapshot, method);
    const ms = performance.now() - t0;
    lines.push(`| ${name} | ${all.hr.toFixed(3)} | ${all.recall.toFixed(3)} | ${all.ndcg.toFixed(3)} |`);
    per.push(`${name} (${ms.toFixed(0)} мс): ${[...perUser.entries()].map(([h, s]) => `${h} NDCG ${s.ndcg.toFixed(2)}`).join(', ')}`);
  }
  lines.push('', ...per);
  const report = lines.join('\n');
  console.log(report);
  const out = flag('--out');
  if (out) writeFileSync(out, `${report}\n`);
}

void main();
