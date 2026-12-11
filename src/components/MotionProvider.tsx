'use client';

import { LazyMotion } from 'framer-motion';

/**
 * framer-motion частями (1.60). `motion.*` тянул в каждую страницу все
 * возможности библиотеки сразу — анимации, жесты, перетаскивание, `layoutId`.
 * Теперь компоненты импортируют `m as motion` — лёгкую оболочку с тем же
 * JSX, — а возможности (`domMax`, `motion-features.ts`) догружаются отдельным
 * куском сразу после страницы. До этого элементы стоят в начальном виде, том
 * же, что нарисовал сервер, и оживают, как только кусок приехал.
 *
 * Под именем `motion`, а не `m`: в коде полно `(m) =>` в `.map`, и `<m.span>`
 * внутри такого колбэка взял бы строку вместо компонента.
 *
 * Не `strict`: забытый где-то настоящий `motion` работает как раньше, только
 * тяжелее, — страница от этого не падает. Ловит его линт (`no-restricted-imports`
 * в `eslint.config.mjs`).
 */
const features = () => import('./motion-features').then((mod) => mod.default);

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <LazyMotion features={features}>{children}</LazyMotion>;
}
