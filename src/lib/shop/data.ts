import 'server-only';

import { zurichMidnight } from '@/lib/calendar/events';
import { dayKey, shiftDay } from '@/lib/calendar/scales';
import { prisma } from '@/lib/db';
import { exerciseOf } from '@/lib/gym/exercises';
import { DEFAULT_LOOK, GOAL_KG, SHOP_FIRST, SHOP_LAST, isLight, isTheme, type PultLook, type PultTheme, type ShopTheme } from './catalog';

/**
 * Магазин: что у кого есть и сколько втроём подняли.
 *
 * Без миграции — в `countdowns`, по строке на вещь:
 *   `shop-theme:<id>`  — тема за шар, в `label` её имя. Только создаётся: ключ
 *                        уникален, и вторую тему не взять даже двумя нажатиями разом;
 *   `shop-toggle:<id>` — забран ли переключатель дня и ночи;
 *   `pult-look:<id>`   — что надето: `тема:свет`.
 * Удаляя человека, убери и их.
 */
export const themeKey = (userId: string) => `shop-theme:${userId}`;
export const toggleKey = (userId: string) => `shop-toggle:${userId}`;
export const lookKey = (userId: string) => `pult-look:${userId}`;

/**
 * Сегодня по Цюриху. В разработке день подменяется — `SHOP_NOW=2027-01-10` в
 * `.env.development.local`: посмотреть закрытый магазин, не дожидаясь десятого.
 */
function today(now: Date): string {
  const forced = process.env.NODE_ENV === 'production' ? undefined : process.env.SHOP_NOW;
  return forced || dayKey(now);
}

export type ShopPhase = 'soon' | 'open' | 'over';
export function shopPhase(now: Date = new Date()): ShopPhase {
  const day = today(now);
  return day < SHOP_FIRST ? 'soon' : day > SHOP_LAST ? 'over' : 'open';
}

/** Сколько дней осталось, считая сегодняшний. */
export function daysLeft(now: Date = new Date()): number {
  const day = today(now);
  const ms = Date.parse(`${SHOP_LAST}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86_400_000) + 1);
}

/** Что надето в пульте. Читается в раскладке, на каждой странице: один запрос по ключам. */
export async function pultLookOf(userId: string, now: Date = new Date()): Promise<PultLook> {
  const rows = await prisma.countdown.findMany({
    where: { key: { in: [themeKey(userId), toggleKey(userId), lookKey(userId)] } },
    select: { key: true, label: true }
  });
  const of = (key: string) => rows.find((r) => r.key === key)?.label;
  const owned = of(themeKey(userId));
  const [theme, light] = (of(lookKey(userId)) ?? '').split(':');
  // После девятого переключатель есть у всех — так решил владелец.
  const toggle = of(toggleKey(userId)) !== undefined || shopPhase(now) === 'over';
  return {
    theme: isTheme(theme) && theme === owned ? theme : DEFAULT_LOOK.theme,
    light: toggle && isLight(light) ? light : DEFAULT_LOOK.light,
    toggle
  };
}

// ─── Тонны ──────────────────────────────────────────────────────────────────

/**
 * Свой вес тоже вес: отжимание, подтягивание и присед без штанги — примерно
 * полчеловека за повтор, пресс — только верх тела. Без этого неделя турника
 * стоила бы ноль. Числа общие на троих: чужой вес из дневника сюда не идёт.
 */
const OWN_KG = 40;
const OWN_CORE_KG = 15;
/** В гравитроне и с резинкой часть веса держит снаряд. */
const ASSISTED_KG = 30;

/** Сколько поднято за подход. Бег и планка — ноль: там нет килограммов. */
export function setKg(set: { exercise: string; weight: number | null; reps: number | null }): number {
  const reps = Math.max(0, set.reps ?? 0);
  const extra = Math.max(0, set.weight ?? 0);
  const it = exerciseOf(set.exercise);
  switch (it?.kind) {
    case 'time':
    case 'cardio':
      return 0;
    case 'body':
      return reps * ((it.muscle === 'core' ? OWN_CORE_KG : OWN_KG) + extra);
    case 'assisted':
      return reps * ASSISTED_KG;
    default:
      return reps * extra;
  }
}

export type Lifter = { id: string; name: string; avatarPreset: string | null; kg: number };

/**
 * Поднято втроём за неделю магазина: все отмеченные подходы из дневника зала,
 * разминка тоже — она такая же настоящая. Считается заново каждый раз: исправил
 * подход — поправился и шар.
 */
export async function lifted(): Promise<{ total: number; people: Lifter[] }> {
  const window = { gte: zurichMidnight(SHOP_FIRST), lt: zurichMidnight(shiftDay(SHOP_LAST, 1)) };
  const [people, sets] = await Promise.all([
    prisma.user.findMany({ orderBy: { createdAt: 'asc' }, select: { id: true, displayName: true, avatarPreset: true } }),
    prisma.gymSet.findMany({
      where: { done: true, OR: [{ doneAt: window }, { doneAt: null, session: { scheduledFor: window } }] },
      select: { exercise: true, weight: true, reps: true, session: { select: { userId: true } } }
    })
  ]);
  const by = new Map<string, number>();
  for (const s of sets) by.set(s.session.userId, (by.get(s.session.userId) ?? 0) + setKg(s));
  const list = people.map((p) => ({ id: p.id, name: p.displayName.split(' ')[0], avatarPreset: p.avatarPreset, kg: Math.round(by.get(p.id) ?? 0) }));
  return { total: list.reduce((sum, p) => sum + p.kg, 0), people: list };
}

export type ShopState = {
  phase: ShopPhase;
  days: number;
  goal: number;
  total: number;
  people: Lifter[];
  /** Цель взята: у каждого горит шар. */
  reached: boolean;
  /** Тема, которую этот человек уже взял за свой шар. */
  owned: ShopTheme | null;
  look: PultLook;
  me: string;
};

export async function shopState(userId: string): Promise<ShopState> {
  const [{ total, people }, row, look] = await Promise.all([
    lifted(),
    prisma.countdown.findUnique({ where: { key: themeKey(userId) }, select: { label: true } }),
    pultLookOf(userId)
  ]);
  return {
    phase: shopPhase(),
    days: daysLeft(),
    goal: GOAL_KG,
    total,
    people,
    reached: total >= GOAL_KG,
    owned: isTheme(row?.label) ? row.label : null,
    look,
    me: userId
  };
}

/** Одной строкой для пульта и новостей: сколько уже есть и горит ли ещё не потраченный шар. */
export async function shopPulse(userId: string): Promise<{ phase: ShopPhase; total: number; days: number; ball: boolean }> {
  const phase = shopPhase();
  if (phase !== 'open') return { phase, total: 0, days: 0, ball: false };
  const [{ total }, mine] = await Promise.all([lifted(), prisma.countdown.count({ where: { key: themeKey(userId) } })]);
  return { phase, total, days: daysLeft(), ball: total >= GOAL_KG && mine === 0 };
}

/** Что сейчас записано в `pult-look`, как есть. */
export async function rawLook(userId: string): Promise<{ theme: PultTheme; light: PultLook['light'] }> {
  const { theme, light } = await pultLookOf(userId);
  return { theme, light };
}
