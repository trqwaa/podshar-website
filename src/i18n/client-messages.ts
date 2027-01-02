import 'server-only';

import { getMessages } from 'next-intl/server';

import type { Locale } from '@/i18n/routing';

/**
 * Which translations travel to the browser, per half of the site.
 *
 * Until this existed the root layout handed `NextIntlClientProvider` the whole
 * catalogue, and next-intl serialises whatever it is given into the page. So
 * the login screen — the one page a stranger can open — shipped every string on
 * the site: the dog's description of each section and what is on it, the
 * profile and calendar forms, 124 greetings and 120 quotes. Nothing secret in
 * there, but it is a private site's whole map and every in-joke, handed to
 * someone who has not been let in. And 38 KB of it on every signed-in page,
 * most of which no client component ever reads.
 *
 * Server components do not need any of this: `getTranslations` reads the
 * catalogue on the server and only the rendered text goes out. These lists are
 * for components marked `'use client'`, and only for them.
 *
 * **A new client component that calls `useTranslations('x')` needs `x` here**,
 * in the list for the half it renders in. Missing, it shows the raw key
 * instead of the text and logs a missing-message error in the console.
 *
 * A path is dotted and may use `*` for one level: `guide.*.here` is the opening
 * line of every section and none of the element descriptions under it.
 */

/** Login, join and reset. The only half a stranger can reach. */
export const SIGNED_OUT = ['auth', 'reset', 'home.language'] as const;

/**
 * Everything behind the login.
 *
 * Deliberately not listed, because no client component reads them:
 * `greeting` (the four lines of the day are rendered on the server), `quotes`
 * (the quote arrives as a string), `weather` (the panel gets server-rendered
 * rows), `meta`, `auth`, `reset`, and all of `guide` except each section's
 * opening line — the element descriptions are for the dog's brief and the
 * keyword fallback, both on the server.
 */
export const SIGNED_IN = [
  'home',
  'nav',
  'sidebar',
  'patches',
  'assistant',
  'guide.*.here',
  // Своё приветствие места, если есть (`guide.gym.hello`, `guide.cinema.hello`):
  // чат открывается им, а не описанием страницы. Без этой строки оно до
  // браузера не доезжало, и тренер в зале здоровался описанием подвала.
  'guide.*.hello',
  'presence',
  'trains',
  'games',
  'calendar',
  'todos',
  'profile',
  'pult',
  'news',
  'people',
  'connections',
  'voice'
] as const;

/**
 * Зал (`/gym`) — свой провайдер внутри своего layout, поверх общего.
 *
 * Раздел большой — дневник, тренировка, питание, сон, — и его строки нужны
 * только на его страницах. Положенные в `SIGNED_IN`, они ехали бы в браузер
 * на каждой странице сайта, включая календарь и поезда. Внутри зала шторка и
 * мопс читают свой, внешний провайдер; компоненты зала — этот.
 */
export const GYM = ['gym', 'voice', 'calendar.prev', 'calendar.next', 'calendar.clear', 'calendar.noDate'] as const;

/**
 * Загрузки из Strong, FatSecret и Zepp Life на странице настроек (1.55) —
 * кусок зала вне зала. Свой провайдер с одними этими строками: весь раздел
 * зала ради трёх блоков ехал бы в браузер с каждой страницей настроек.
 */
export const IMPORTS = ['gym.imports', 'gym.strong', 'gym.fatsecret', 'gym.sleep.import', 'gym.errors'] as const;

/**
 * Кино (`/cinema`, 1.80) — свой провайдер в своём layout, как у зала: лента,
 * профиль и импорт нужны только на его странице.
 */
export const CINEMA = ['cinema'] as const;

/** Галерея (`/gallery`, 1.90) — свой провайдер в своём layout. */
export const GALLERY = ['gallery'] as const;

/** Магазин (`/shop`, 1.91) — свой провайдер на своей странице. Пульт и аватарки читают общий. */
export const SHOP = ['shop', 'pult', 'nav'] as const;

type Tree = { [key: string]: string | Tree };

export async function clientMessages(locale: Locale, paths: readonly string[]): Promise<Tree> {
  return pick((await getMessages({ locale })) as Tree, paths);
}

export function pick(source: Tree, paths: readonly string[]): Tree {
  const out: Tree = {};
  for (const path of paths) copy(source, out, path.split('.'), path, true);
  return out;
}

function copy(
  from: Tree,
  to: Tree,
  [head, ...rest]: string[],
  path: string,
  /** False once a wildcard has been passed: below `*`, a sibling without the key is normal. */
  strict: boolean
) {
  const wild = head === '*';
  const keys = wild ? Object.keys(from) : [head];

  for (const key of keys) {
    const value = from[key];

    if (value === undefined) {
      if (!strict) continue;
      // A name spelt wrong in the lists above. Loud in development, where it
      // costs a glance; a warning in production, where throwing here would
      // take every page of the half down with it over one missing label.
      const problem = `[podshar] client-messages: "${path}" names nothing in the catalogue`;
      if (process.env.NODE_ENV !== 'production') throw new Error(problem);
      console.warn(problem);
      continue;
    }

    if (rest.length === 0) {
      to[key] = value;
      continue;
    }

    // Under a wildcard some siblings are plain strings (`guide.hello` next to
    // `guide.home`); they simply have no `here` to take.
    // Собранное заранее сообщение (1.60, `precompile`) может быть массивом —
    // это тоже лист, а не ветка.
    if (typeof value !== 'object' || Array.isArray(value)) continue;

    const branch = (to[key] ??= {}) as Tree;
    copy(value, branch, rest, path, strict && !wild);
  }
}
