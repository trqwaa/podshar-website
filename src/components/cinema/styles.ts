/**
 * Классы кнопок и полей кино — строками, без `'use client'`: их берут и
 * серверный профиль, и клиентские лента с импортом. Таблетки без серых рамок,
 * как в зале с 1.52; поля — 16px на телефоне, иначе айфон зумит страницу.
 */

export const BUTTON =
  'ps-press rounded-full bg-ink px-4 py-2 text-sm font-semibold lowercase text-surface transition-opacity hover:opacity-90 disabled:opacity-40';
export const GHOST =
  'ps-press rounded-full bg-sunk px-4 py-2 text-sm font-semibold lowercase text-ink transition-colors hover:bg-rule-soft disabled:opacity-40';
export const INPUT =
  'w-full min-w-0 rounded-[12px] border-2 border-rule bg-canvas px-3 py-2 text-[1rem] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-ink sm:text-[0.9375rem]';
export const CHIP = 'rounded-full px-2.5 py-1 text-xs font-semibold lowercase';
export const TAB = 'ps-press relative shrink-0 rounded-full px-4 py-2 text-sm font-semibold lowercase';
/** Та же мягкая кнопка, но на серой подложке — белая. */
export const GHOST_LIGHT =
  'ps-press rounded-full bg-surface px-4 py-2 text-sm font-semibold lowercase text-ink transition-colors hover:bg-rule-soft disabled:opacity-40';
