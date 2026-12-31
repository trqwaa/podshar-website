'use client';

import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { usePathname } from '@/i18n/routing';
import { Garland } from './Garland';
import { Snowfall } from './Snowfall';

const never = () => () => {};
/** Шапка страницы — та, что над `main`: своя `header` есть и у шторки, и она в документе раньше. */
const topBar = () => document.querySelector('main')?.parentElement?.querySelector<HTMLElement>(':scope > header') ?? null;

/**
 * Снег и гирлянда новогодней недели — одной строкой в каждом макете.
 *
 * Гирлянда висит на линии шапки и ездит вместе с ней, но приходит туда
 * порталом: праздник на неделю, и вписывать его в общий шелл незачем. Шапке
 * нужен только `position`. В кино своя вывеска с бегущими лампочками — вторая
 * гирлянда рядом с ней лишняя.
 */
export function Festive() {
  const pathname = usePathname();
  const bar = useSyncExternalStore(never, topBar, () => null);
  return (
    <>
      {bar && !pathname.startsWith('/cinema') ? createPortal(<Garland />, bar) : null}
      <Snowfall />
    </>
  );
}
