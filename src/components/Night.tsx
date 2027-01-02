'use client';

import { useEffect, useRef } from 'react';

import { onLight, saidLight } from '@/lib/light';
import { isNight, type Light } from '@/lib/shop/catalog';
import { moodAt } from '@/lib/sun';

const html = () => document.documentElement;

/**
 * Ночь на всём сайте (1.91): `data-night` на `<html>`, а палитру под ним меняет
 * `globals.css`. Первый кадр темнит скрипт из раскладки — иначе сайт каждый раз
 * вспыхивал бы белым; дальше за светом следит этот компонент.
 *
 * Меняется он кругом от того места, где нажали: снимок новой страницы
 * раскрывается поверх старой (View Transitions). Браузер постарше просто
 * переключится.
 */
export function Night({ light }: { light: Light }) {
  const now = useRef(light);

  useEffect(() => {
    const apply = () => {
      const night = isNight(now.current, moodAt(Date.now()));
      html().toggleAttribute('data-night', night);
      // Полоса над сайтом на айфоне — того же цвета, что и страница.
      const [r, g, b] = getComputedStyle(html()).getPropertyValue('--canvas').trim().split(/\s+/);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', `rgb(${r}, ${g}, ${b})`);
    };
    now.current = saidLight() ?? light;
    apply();
    // «По закату» темнеет само, пока страница открыта.
    const timer = setInterval(apply, 60_000);
    const off = onLight(({ light: next, x, y }) => {
      const was = html().hasAttribute('data-night');
      now.current = next;
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (x === undefined || y === undefined || calm || !document.startViewTransition || was === isNight(next, moodAt(Date.now()))) return apply();
      html().dataset.turning = '';
      const turn = document.startViewTransition(apply);
      const far = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
      turn.ready
        .then(() =>
          html().animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
            { duration: 720, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::view-transition-new(root)' }
          )
        )
        .catch(() => {});
      turn.finished.finally(() => delete html().dataset.turning);
    });
    return () => {
      clearInterval(timer);
      off();
    };
  }, [light]);

  // Вышел — у входа всегда день.
  useEffect(() => () => void html().removeAttribute('data-night'), []);
  return null;
}
