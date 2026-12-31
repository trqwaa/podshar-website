/**
 * Стенд рекомендаций кино: прячет часть оценок человека и смотрит, попадают
 * ли спрятанные высокие оценки в топ-10 ленты.
 *
 * Метрики — на каждого, у кого не меньше двадцати оценок, шесть раз по пять
 * разбиений на 20 %, среднее (одно разбиение на троих шумит на 0.05):
 *   HR@10      доля разбиений, где хоть одна спрятанная высокая оценка в топ-10;
 *   Recall@10  сколько спрятанных высоких попало в топ-10, из min(10, всех);
 *   NDCG@10    то же с весом по месту — первое место дороже десятого;
 *   AUC        как часто любимое стоит выше нелюбимого: 0.5 — наугад. Первые
 *              три награждают за «найти то, что он и так посмотрел», эта — за вкус.
 * «Высокая» — не ниже max(7, среднее человека + пол-разброса), «низкая» — ниже
 * среднего на 0.4 разброса.
 *
 * `--feed` — не точность, а поведение ленты (1.81): как пять быстрых свайпов
 * одного жанра меняют его долю в следующих двадцати карточках и что будет за
 * четыреста карточек подряд — повторы и разведка.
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
 *   npx tsx scripts/cinema-bench.ts --from <файл> --feed  свайпы жанра и длинный заход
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
  feedOf,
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

const ZERO: Weights = { content: 0, near: 0, audience: 0, friends: 0, quality: 0, pop: 0, pool: 0, session: 0 };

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
  'всё вместе (без разнообразия)': engine(DEFAULT_WEIGHTS),
  'лента: первые десять карточек': (cat, userId, marks, now) => recommend(cat, { userId, marks, now, count: 10, feed: true }).map((p) => p.id)
};

// ─── Прогон ─────────────────────────────────────────────────────────────────

/** Повторяемый генератор: одни и те же разбиения на каждом прогоне. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

type Score = { hr: number; recall: number; ndcg: number; n: number; auc: number; pairs: number };
const EMPTY: Score = { hr: 0, recall: 0, ndcg: 0, n: 0, auc: 0, pairs: 0 };
const mean = (s: Score): Score => ({ ...s, hr: s.hr / s.n, recall: s.recall / s.n, ndcg: s.ndcg / s.n, auc: s.pairs ? s.auc / s.pairs : NaN });

function evaluate(snapshot: Snapshot, method: Ranker, { folds = 5, seeds = [42, 7, 99, 5, 77, 1234] } = {}): { all: Score; perUser: Map<string, Score> } {
  const cat = buildCatalog(snapshot.titles);
  // «Сейчас» — через месяц после последней метки: штрафы «только что» и
  // «недавно показанное» на стенде не должны мешать вкусу.
  const now = Math.max(0, ...snapshot.marks.map((m) => Math.max(m.reactedAt ?? 0, m.shownAt ?? 0))) + 30 * 86_400_000;
  const perUser = new Map<string, Score>();

  for (const member of snapshot.members) {
    const own = snapshot.marks.filter((m) => m.userId === member.id && m.rating !== null);
    if (own.length < 20) continue;
    const score: Score = { ...EMPTY };
    for (const seed of seeds) {
      const random = rng(seed);
      const order = own.map((m) => ({ m, k: random() })).sort((a, b) => a.k - b.k).map((x) => x.m);
      for (let f = 0; f < folds; f++) {
        const hidden = order.filter((_, k) => k % folds === f);
        const hiddenIds = new Set(hidden.map((m) => m.titleId));
        const marks = snapshot.marks.filter((m) => !(m.userId === member.id && hiddenIds.has(m.titleId)));
        const stats = ratingStats(marks.filter((m) => m.userId === member.id));
        const bar = Math.max(7, stats.mean + 0.5 * stats.sd);
        const loved = new Set(hidden.filter((m) => (m.rating as number) >= bar).map((m) => m.titleId));
        if (loved.size === 0) continue;
        const list = method(cat, member.id, marks, now);
        const hits = list.slice(0, 10).map((id) => loved.has(id));
        const dcg = hits.reduce((s, h, k) => s + (h ? 1 / Math.log2(k + 2) : 0), 0);
        const ideal = Array.from({ length: Math.min(10, loved.size) }, (_, k) => 1 / Math.log2(k + 2)).reduce((a, b) => a + b, 0);
        score.hr += hits.some(Boolean) ? 1 : 0;
        score.recall += hits.filter(Boolean).length / Math.min(10, loved.size);
        score.ndcg += dcg / ideal;
        score.n += 1;
        // Десять карточек — не порядок всего каталога: по ним AUC не посчитать.
        if (list.length <= 10) continue;
        const place = new Map(list.map((id, k) => [id, k]));
        const low = hidden.filter((m) => (m.rating as number) <= stats.mean - 0.4 * stats.sd).flatMap((m) => place.get(m.titleId) ?? []);
        const high = [...loved].flatMap((id) => place.get(id) ?? []);
        if (low.length === 0 || high.length === 0) continue;
        score.auc += high.reduce((s, h) => s + low.filter((l) => h < l).length, 0) / (high.length * low.length);
        score.pairs += 1;
      }
    }
    if (score.n > 0) perUser.set(member.handle, mean(score));
  }
  // Среднее — по людям, а не по оценкам: у одного их двадцать, у другого четыреста.
  const people = [...perUser.values()];
  const all = people.reduce((s, p) => ({ hr: s.hr + p.hr, recall: s.recall + p.recall, ndcg: s.ndcg + p.ndcg, n: s.n + 1, auc: s.auc + (p.pairs ? p.auc : 0), pairs: s.pairs + (p.pairs ? 1 : 0) }), { ...EMPTY });
  return { all: people.length ? mean(all) : all, perUser };
}

// ─── Поведение ленты ────────────────────────────────────────────────────────

/** Пройти `count` карточек, как это делает экран: пачка баллов, две карточки впереди, новая очередь. */
function walk(snapshot: Snapshot, cat: Catalog, userId: string, start: number, count: number, first: { id: string; reaction: 'seen' | 'pass' | 'look' }[] = []) {
  const marks = snapshot.marks.slice();
  let now = start;
  const show = (titleId: string, reaction: Mark['reaction']) => {
    now += 4000;
    const at = marks.findIndex((m) => m.userId === userId && m.titleId === titleId);
    const old = marks[at] ?? { userId, titleId, rating: null, watched: false, want: false, reaction: null, reactedAt: null, shownAt: null, shows: 0 };
    marks.splice(at < 0 ? marks.length : at, at < 0 ? 0 : 1, { ...old, reaction, shownAt: now, shows: old.shows + 1 });
  };
  for (const f of first) show(f.id, f.reaction);
  const seen: string[] = [];
  let explored = 0;
  let queue: { id: string; explore?: boolean }[] = [];
  while (seen.length < count) {
    const ahead = queue.slice(0, 2);
    queue = [...ahead, ...feedOf(cat, { userId, marks, now, count: 10, shown: ahead.map((c) => c.id), feed: true }).list];
    if (queue.length === 0) break;
    for (const card of queue.splice(0, 4)) {
      show(card.id, 'seen');
      seen.push(card.id);
      if (card.explore) explored += 1;
    }
  }
  return { seen: seen.slice(0, count), explored };
}

function behave(snapshot: Snapshot) {
  const cat = buildCatalog(snapshot.titles);
  const start = Math.max(0, ...snapshot.marks.map((m) => Math.max(m.reactedAt ?? 0, m.shownAt ?? 0))) + 12 * 3_600_000;
  const genres = (id: string) => cat.titles[cat.byId.get(id) as number].genres;
  const share = (ids: string[], g: string) => ids.filter((id) => genres(id).includes(g)).length / Math.max(1, ids.length);
  const pct = (x: number) => `${Math.round(x * 100)} %`;
  const total = { n: 0, usual: 0, pass: 0, look: 0, fell: 0 };
  console.log('| жанр | обычно | после пяти быстрых свайпов | после пяти долгих |\n|---|---|---|---|');
  snapshot.members.forEach((member, who) => {
    const usual = walk(snapshot, cat, member.id, start, 25).seen;
    const top = [...new Set(usual.flatMap(genres))].map((g) => ({ g, s: share(usual, g) })).filter((x) => x.s >= 0.2).sort((a, b) => b.s - a.s).slice(0, 5);
    for (const { g } of top) {
      // Пять самых близких тайтлов этого жанра — их и смахиваем.
      const five = scoreCandidates(cat, { userId: member.id, marks: snapshot.marks, now: start, count: 0, feed: true })
        .scored.filter((s) => !s.resting && cat.titles[s.i].genres.includes(g))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map((s) => cat.titles[s.i].id);
      const after = (reaction: 'seen' | 'pass' | 'look') => share(walk(snapshot, cat, member.id, start, 20, five.map((id) => ({ id, reaction }))).seen, g);
      const [usually, pass, look] = [after('seen'), after('pass'), after('look')];
      total.n += 1;
      total.usual += usually;
      total.pass += pass;
      total.look += look;
      total.fell += pass < usually ? 1 : 0;
      console.log(`| ${who + 1}: ${g} | ${pct(usually)} | ${pct(pass)} | ${pct(look)} |`);
    }
  });
  if (total.n) console.log(`| всего ${total.n}, упало у ${total.fell} | ${pct(total.usual / total.n)} | ${pct(total.pass / total.n)} | ${pct(total.look / total.n)} |`);
  console.log('');
  snapshot.members.forEach((member, who) => {
    const { seen, explored } = walk(snapshot, cat, member.id, start, 400);
    const last = new Map<string, number>();
    let gap = Infinity;
    let first = -1;
    seen.forEach((id, k) => {
      const before = last.get(id);
      if (before !== undefined) {
        gap = Math.min(gap, k - before);
        if (first < 0) first = k;
      }
      last.set(id, k);
    });
    console.log(`${who + 1}: карточек подряд ${seen.length}, ${first < 0 ? 'без повторов' : `первый повтор на ${first}-й, ближайший через ${gap}`}, разведки ${explored}`);
  });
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
  const w = DEFAULT_WEIGHTS;
  for (const { i, score, z } of scored.slice(0, 15)) {
    console.log(`${cat.titles[i].title.slice(0, 41).padEnd(42)}${f(score)}${f(w.content * z.content)}${f(w.near * z.near)}${f(w.audience * z.audience)}${f(w.friends * z.friends)}${f(w.quality * z.quality)}${f(w.pool * z.pool)}`);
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
  if (args.includes('--feed')) {
    behave(snapshot);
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
    '| метод | HR@10 | Recall@10 | NDCG@10 | AUC |',
    '|---|---|---|---|---|'
  ];
  const per: string[] = [];
  for (const [name, method] of Object.entries(METHODS)) {
    const t0 = performance.now();
    const { all, perUser } = evaluate(snapshot, method);
    const ms = performance.now() - t0;
    const auc = (x: Score) => (x.pairs ? x.auc.toFixed(3) : '—');
    lines.push(`| ${name} | ${all.hr.toFixed(3)} | ${all.recall.toFixed(3)} | ${all.ndcg.toFixed(3)} | ${auc(all)} |`);
    per.push(`${name} (${ms.toFixed(0)} мс): ${[...perUser.entries()].map(([h, s]) => `${h} NDCG ${s.ndcg.toFixed(2)} AUC ${auc(s)}`).join(', ')}`);
  }
  lines.push('', ...per);
  const report = lines.join('\n');
  console.log(report);
  const out = flag('--out');
  if (out) writeFileSync(out, `${report}\n`);
}

void main();
