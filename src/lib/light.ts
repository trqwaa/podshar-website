'use client';

import { useSyncExternalStore } from 'react';

import type { Light } from './shop/catalog';

/**
 * Свет меняют из трёх мест — пульт, профиль, магазин, — а слушают все они и сам
 * сайт (`components/Night.tsx`). Раскладка узнала бы о новом свете только со
 * следующей загрузкой, а темнеть надо сейчас, поэтому сказанное на этой
 * странице помнит модуль: оно новее того, что приехало с сервера.
 */
export type Turn = { light: Light; /** Откуда расходится круг; нет — сменить сразу. */ x?: number; y?: number };

let said: Light | null = null;
const ears = new Set<(turn: Turn) => void>();

export function turnLight(turn: Turn) {
  said = turn.light;
  ears.forEach((hear) => hear(turn));
}
export const saidLight = () => said;
export function onLight(hear: (turn: Turn) => void): () => void {
  ears.add(hear);
  return () => void ears.delete(hear);
}

/** Свет прямо сейчас: сказанное здесь, а пока молчали — с сервера. */
export const useLight = (given: Light): Light => useSyncExternalStore(onLight, saidLight, () => null) ?? given;
