/**
 * Магазин на одну неделю: что в нём лежит и когда он открыт. Читают и сервер, и
 * браузер, поэтому здесь только имена и числа — база в `data.ts`.
 *
 * Бета (решения владельца от 2 января 2027): втроём поднимаем пятьдесят тонн до
 * 9 января включительно — у каждого загорается шар, шар меняется на одну тему
 * пульта. После девятого магазин остаётся на месте, но закрыт.
 */

import type { Mood } from '@/lib/sun';

/** Темы за шар. Каждому — одна. */
export const THEMES = ['core', 'swarm', 'hill'] as const;
export type ShopTheme = (typeof THEMES)[number];
/** Лёд — пульт по умолчанию, он у всех и не продаётся. */
export type PultTheme = 'ice' | ShopTheme;

/**
 * Свет. `auto` — пока не трогали: сайт светлый, а пульт темнеет по закату, как
 * было всегда. Дальше решает хозяин переключателя, и решает сразу за весь сайт:
 * день, ночь или `sun` — по закату и там, и там.
 *
 * Отдельный `sun`, а не тот же `auto`: после девятого переключатель появится у
 * всех, и сайт стемнел бы вечером у того, кто об этом не просил.
 */
export const LIGHTS = ['day', 'night', 'sun'] as const;
export type Light = 'auto' | (typeof LIGHTS)[number];

/** Как выглядит пульт у этого человека и есть ли у него переключатель. */
export type PultLook = { theme: PultTheme; light: Light; toggle: boolean };
export const DEFAULT_LOOK: PultLook = { theme: 'ice', light: 'auto', toggle: false };

/** Первый и последний день, по Цюриху. Последний — включительно. */
export const SHOP_FIRST = '2027-01-02';
export const SHOP_LAST = '2027-01-09';
/** Сколько поднять втроём. */
export const GOAL_KG = 50_000;

export const isTheme = (v: unknown): v is ShopTheme => THEMES.includes(v as ShopTheme);
export const isLight = (v: unknown): v is Light => v === 'auto' || LIGHTS.includes(v as never);
/** Темно ли на сайте. */
export const isNight = (light: Light, mood: Mood): boolean => light === 'night' || (light === 'sun' && mood !== 'day');
/** Темно ли в пульте. */
export const isPultDark = (light: Light, mood: Mood): boolean => isNight(light, mood) || (light === 'auto' && mood !== 'day');
