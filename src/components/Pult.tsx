'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m as motion, useReducedMotion } from 'framer-motion';
import { useLocale, useTranslations } from 'next-intl';

import { usePathname, useRouter } from '@/i18n/routing';
import { EPIC_COOKIE, EPIC_SEEN } from '@/lib/epic-keys';
import { ALL_PLACES, HOME, type Place } from '@/lib/navigation';
import type { PultSky } from '@/lib/pult';
import { turnLight, useLight } from '@/lib/light';
import { setLight } from '@/lib/shop/actions';
import { DEFAULT_LOOK, isPultDark, type Light, type PultLook } from '@/lib/shop/catalog';
import { moodAt, type Mood } from '@/lib/sun';
import { EpicIntro } from './EpicIntro';
import type { Weather } from './pult/scenes/gl';
import { stage } from './pult/stage';
import css from './pult/pult.module.css';

/**
 * Пульт: весь сайт за красной кнопкой ПХ.
 *
 * Кнопку жмут — главная разлетается, и под ней живая сцена. Слева разделы
 * словами, без плашек и рамок, справа сцена, и она идёт за выбором: во «льду»
 * камера ныряет вдоль айсберга, у «ядра» загорается орбита, «рой» складывается
 * в то, на что смотришь, в «сайлент хилле» туман сгущается и из него выходят.
 * На самом дне каждой — мопс. Сцены — `pult/scenes/`, холст — `pult/stage.ts`,
 * слова — `pult/pult.module.css`. Какая тема у кого — `lib/shop`.
 *
 * Первое нажатие за заход на сайт сначала играет заставку на весь экран
 * (`EpicIntro`): «тебя приветствует весь легион» и ещё тысяча таких. Фраза
 * приходит с сервера готовой (`lib/epic.ts`), здесь только «было или нет».
 *
 * Механика — от командных строк вроде Spotlight: одно поле, самый короткий путь
 * куда угодно. Своё здесь:
 *
 *   - раздел отвечает, а не только ведёт: рядом с названием живой ответ
 *     (`/api/pult`) — когда поезд, что сегодня, сколько на доске;
 *   - поиск не перестраивает список, а гасит то, что не подошло;
 *   - ищет по словам, по которым мопс понимает, куда вести (`navigation.ts`),
 *     и прощает раскладку: «gjtplf» — это «поезда»;
 *   - что не нашлось — уходит мопсу первой строкой;
 *   - на телефоне выбирает прокрутка: сцена идёт за пальцем.
 *
 * Список разделов берётся из `navigation.ts` целиком: новый раздел появится
 * сам, ему останется дать место в `ORDER` и фигуру рою.
 *
 * Открывается отовсюду: кнопкой на главной, красной точкой в шапке, клавишей
 * `/` или Ctrl+K. «Назад» из раздела, в который пришли из пульта, возвращает в
 * пульт с тем же набранным текстом.
 */

export const PULT_OPEN = 'podshar:pult';
/** Подгрузить ответы заранее: курсор подбирается к кнопке или точке. */
export const PULT_WARM = 'podshar:pult-warm';
/** Передать мопсу набранное (или просто открыть его, если текста нет). Слушает `RightAIChat`. */
export const PULT_ASK = 'podshar:ask';

export type PultOrigin = {
  /** Центр, из которого раскрывается пульт, в пикселях окна. */
  x: number;
  y: number;
  /** Радиус того, из чего он вылетает: у кнопки — её край, у точки — почти ноль. */
  r?: number;
  /** Без красной волны: пульт возвращается, а не взрывается. */
  quiet?: boolean;
  /**
   * Открыли кнопкой, а не клавишами: тогда, если за этот заход ещё не было,
   * играет заставка. Кто открывает с клавиатуры, хочет искать, а не смотреть.
   */
  epic?: boolean;
};

/**
 * Круг, которым пульт раскрывается и схлопывается, — в долях окна, а не в
 * пикселях.
 *
 * В пикселях он считался по окну на момент открытия: развернули окно на весь
 * экран или нажали F11 — и страница торчала из-за круга, пока следующая
 * перерисовка не досчитывала его, да ещё с анимацией (жалоба владельца от 25
 * октября 2026). Проценты у `circle()` браузер считает от текущего окна сам:
 * центр — от ширины и высоты, радиус — от √(ширина² + высота²)/√2. Радиус «до
 * дальнего угла» в этих долях не больше √2·max(доли до края по x и по y) — им
 * накрывается окно любых пропорций, и пересчитывать круг не надо вовсе.
 */
type Reveal = { button: string; dot: string; full: string };

function revealFrom(o: PultOrigin): Reveal {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const fx = o.x / w;
  const fy = o.y / h;
  const unit = Math.hypot(w, h) / Math.SQRT2;
  const circle = (r: number) => `circle(${r.toFixed(3)}% at ${(fx * 100).toFixed(3)}% ${(fy * 100).toFixed(3)}%)`;
  return {
    button: circle(((o.r ?? 0) / unit) * 100),
    dot: circle(0),
    // Плюс процент — запас на сглаживание края круга.
    full: circle(Math.SQRT2 * Math.max(fx, 1 - fx, fy, 1 - fy) * 100 + 1)
  };
}

export const openPult = (origin: PultOrigin) =>
  window.dispatchEvent(new CustomEvent<PultOrigin>(PULT_OPEN, { detail: origin }));
export const warmPult = () => window.dispatchEvent(new Event(PULT_WARM));

// ─── Возврат «назад» в пульт ────────────────────────────────────────────────

/**
 * Откуда в раздел пришли из пульта. В `sessionStorage`, а не в состоянии
 * истории: в `history.state` Next хранит своё дерево, и чужие поля там —
 * способ однажды сломать ему навигацию.
 */
const RETURN_KEY = 'podshar:pult-return';
/** Через полчаса «назад» уже не про пульт: человек давно занят другим. */
const RETURN_TTL = 30 * 60_000;

type Return = {
  from: string;
  to: string;
  query: string;
  at: number;
  /** `history.length` по приходе в раздел: шагнул дальше — «назад» уже не про пульт. */
  depth?: number;
  /** Адрес по приходе: путь с параметрами. */
  href?: string;
  /** Когда стрелка отправила «назад»: второй щелчок в эти секунды не шагает ещё раз. */
  leaving?: number;
};

/** Браузеры перестают считать `history.length` на пятидесяти: выше — счёт врёт. */
const HISTORY_CAP = 50;
/** Сколько ждать, что «назад» долетит, прежде чем снова пускать стрелку. */
const LEAVING_MS = 3000;

/** Путь без языка, как его отдаёт `usePathname` next-intl: `/ru/calendar` → `/calendar`. */
const stripLocale = (path: string) => path.replace(/^\/(en|ru|uk|de)(?=\/|$)/, '') || '/';

function readReturn(): Return | null {
  try {
    const raw = window.sessionStorage.getItem(RETURN_KEY);
    const value = raw ? (JSON.parse(raw) as Return) : null;
    return value && Date.now() - value.at < RETURN_TTL ? value : null;
  } catch {
    return null;
  }
}

function writeReturn(value: Return | null) {
  try {
    if (value) window.sessionStorage.setItem(RETURN_KEY, JSON.stringify(value));
    else window.sessionStorage.removeItem(RETURN_KEY);
  } catch {
    // Приватное окно без хранилища: «назад» просто поведёт на главную, как раньше.
  }
}

/**
 * Стрелка «назад» в шапке. Если в этот раздел пришли из пульта — шаг назад по
 * истории, и пульт откроется снова (его ловит `popstate`). Иначе — `false`, и
 * стрелка ведёт на главную, как всегда: тогда в истории позади может быть
 * чужой сайт, и `history.back()` увёл бы с Podshar.
 */
export function backToPult(pathname: string): boolean {
  const back = readReturn();
  if (!back || back.to !== pathname) return false;
  // После прихода из пульта человек мог полистать недели или сменить вкладку —
  // это новые записи истории, и `history.back()` вернул бы на прошлую неделю, а
  // не в пульт. Тогда стрелка ведёт на главную, как всегда. Узнаём это по
  // адресу (тот же — никуда не ходил) или по длине истории (та же — менял
  // только `replaceState`, как выбор дня в календаре). Длина работает только до
  // пятидесяти: дальше браузеры её не растят, и она совпадала бы всегда.
  const here = window.location.pathname + window.location.search;
  const length = window.history.length;
  const samePlace = back.href === here;
  const sameDepth = length < HISTORY_CAP && back.depth === length;
  if (!samePlace && !sameDepth) return false;
  // Второй щелчок, пока возвращаемся и страница ещё грузится, — ничего. Иначе
  // `history.back()` срабатывал дважды и проскакивал мимо пульта, вплоть до
  // чужого сайта позади. Через три секунды отметка не держит: если «назад»
  // так и не увёл со страницы, стрелка снова работает.
  if (back.leaving && Date.now() - back.leaving < LEAVING_MS) return true;
  writeReturn({ ...back, leaving: Date.now() });
  window.history.back();
  return true;
}

// ─── Порядок разделов ──────────────────────────────────────────────────────────

/** Живые разделы от самого будничного к самому редкому. */
const ORDER = ['trains', 'calendar', 'todos', 'gym', 'shop', 'cinema', 'gallery', 'games', 'home', 'patches', 'profile'];
/** Будущие — от понятного всем к понятному троим. На дне — свои шутки. */
const DEEP_ORDER = ['memes', 'music', 'wallOfShame', 'radar', 'geopolitics', 'traphouse', 'ballick'];
/** Ответы свежие минуту: поезд за это время не успевает уйти незамеченным. */
const FRESH_MS = 60_000;
/** Сколько сцена ныряет до перехода: столько, чтобы это успели увидеть. */
const DIVE_MS = 380;
const EASE = [0.22, 1, 0.36, 1] as const;

// Русская раскладка поверх английской и обратно: набрал «gjtplf», забыв
// переключить, — ищется и «поезда». Украинские і/ї/є стоят там же, где ы/ъ/э.
const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
const RU = 'йцукенгшщзхъфывапролджэячсмитьбюё';
const SWAP = new Map<string, string>();
for (let i = 0; i < EN.length; i++) {
  SWAP.set(EN[i], RU[i]);
  SWAP.set(RU[i], EN[i]);
}
SWAP.set('і', 's').set('ї', ']').set('є', "'");
// Украинская раскладка отличается от русской тремя клавишами: на месте ы, ъ и э
// стоят і, ї и є. Набранное латиницей проверяется в обоих вариантах, иначе
// «suhb» становилось «ыгри» и не находило «ігри».
const UK_SWAP = new Map(SWAP);
UK_SWAP.set('s', 'і').set(']', 'ї').set("'", 'є');

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const swapLayout = (s: string, map: Map<string, string> = SWAP) => [...s].map((c) => map.get(c) ?? c).join('');

/** Насколько раздел похож на набранное. 0 — не похож. */
function score(label: string, terms: string[], answer: string | undefined, q: string): number {
  const name = norm(label);
  if (name.startsWith(q)) return 100;
  if (name.includes(q)) return 80;

  let best = 0;
  for (const raw of terms) {
    const term = norm(raw);
    if (!term) continue;
    // Набираешь начало слова из словаря («пое» → «поезд»)…
    if (q.length >= 2 && term.startsWith(q)) best = Math.max(best, 60);
    // …или набрал целое слово, внутри которого стоит основа («поездов» ⊃ «поезд»).
    else if (term.length >= 3 && q.includes(term)) best = Math.max(best, 55);
  }
  // Поиск по ответу — бесплатный поиск внутрь: «зубной» находит календарь.
  if (answer && q.length >= 3 && norm(answer).includes(q)) best = Math.max(best, 30);
  return best;
}

const termsOf = (p: Place) => [...p.terms, ...(p.elements ?? []).flatMap((e) => e.terms)];
const DOG_TERMS = HOME.elements?.find((e) => e.id === 'dog')?.terms ?? [];

/** Точка, из которой вылетать без кнопки: красная точка в шапке, если она есть. */
function fromDot(): PultOrigin {
  const dot = document.querySelector<HTMLElement>('[data-pult-dot]')?.getBoundingClientRect();
  return dot && dot.width
    ? { x: dot.left + dot.width / 2, y: dot.top + dot.height / 2, r: 6 }
    : { x: window.innerWidth / 2, y: window.innerHeight / 3 };
}

/**
 * Заставка — раз за заход на сайт: отметка в `sessionStorage`, который живёт,
 * пока открыта вкладка. Счётчик в куке — для сервера: по нему он выбирает фразу
 * следующего захода (`lib/epic.ts`), и тысяча фраз идёт по кругу без повторов.
 * Он же выбирает манеру появления, чтобы и она не повторялась подряд.
 */
function claimIntro(text: string): { text: string; variant: number } | null {
  try {
    if (window.sessionStorage.getItem(EPIC_SEEN)) return null;
    window.sessionStorage.setItem(EPIC_SEEN, '1');
  } catch {
    // Без хранилища заставка играла бы на каждое нажатие — лучше ни разу.
    return null;
  }
  const n = Number(document.cookie.match(new RegExp(`(?:^|; )${EPIC_COOKIE}=(\\d+)`))?.[1] ?? 0);
  document.cookie = `${EPIC_COOKIE}=${n + 1}; path=/; max-age=${400 * 86_400}; samesite=lax`;
  return { text, variant: n % 4 };
}

const rankIn = (list: string[]) => (p: Place) => {
  const i = list.indexOf(p.id);
  return i < 0 ? list.length : i;
};
const sorted = (status: Place['status'], list: string[]) => {
  const rank = rankIn(list);
  return ALL_PLACES.filter((p) => p.status === status).sort((a, b) => rank(a) - rank(b));
};
/** Куда можно пойти, и что пока только обещано: оно стоит одной тихой строкой. */
const LIVE = sorted('live', ORDER);
const SOON = sorted('planned', DEEP_ORDER);

/** Насколько вырастает выбранное слово и его соседи. На телефоне скромнее: ширины нет. */
const GROW = [1.44, 1.12, 1.04];
const GROW_PHONE = [1.24, 1.06, 1];
/** На сколько соседи расступаются, пиксели: рядом, через одного, остальные. */
const PART = [0, 6, 8, 9];

/** Погода Цюриха для неба надо льдом. Молчит — ясно: выдумывать дождь хуже. */
function weatherOf(sky: PultSky | null, blood: boolean): Weather {
  const w: Weather = { cloud: 0, rain: 0, snow: 0, fog: 0, blood: blood ? 1 : 0 };
  const more = (part: Partial<Weather>) => Object.assign(w, part);
  switch (sky?.condition) {
    case 'partly':
      return more({ cloud: 0.3 });
    case 'cloudy':
      return more({ cloud: 0.8 });
    case 'fog':
      return more({ cloud: 0.5, fog: 1 });
    case 'drizzle':
      return more({ cloud: 0.7, rain: 0.45 });
    case 'rain':
      return more({ cloud: 0.85, rain: 0.8 });
    case 'showers':
    case 'thunder':
      return more({ cloud: 0.95, rain: 1 });
    case 'snow':
      return more({ cloud: 0.7, snow: 1 });
    default:
      return w;
  }
}

/** Случайное число от буквы, одно и то же каждый раз: 0…1. */
const chance = (n: number) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};

/** Слово по буквам. Читает его скринридер целиком, а не по слогам. */
function Word({ text, seed }: { text: string; seed: number }) {
  const letters = [...text];
  const loose = 1 + Math.floor(chance(seed + 5) * Math.max(1, letters.length - 2));
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {letters.map((c, i) => (
          <i
            key={i}
            className={css.letter}
            data-loose={i === loose || undefined}
            style={{ '--i': i, '--r': chance(seed * 31 + i).toFixed(3), '--q': chance(seed * 17 + i * 3 + 1).toFixed(3) } as React.CSSProperties}
          >
            {c}
          </i>
        ))}
      </span>
    </>
  );
}

type Band = {
  key: string;
  kind: 'place' | 'dog';
  place?: Place;
  label: string;
  answer?: string;
  here: boolean;
  terms: string[];
};

export function Pult({ epic = null, look = DEFAULT_LOOK }: { epic?: string | null; look?: PultLook }) {
  const t = useTranslations('pult');
  const tNav = useTranslations('nav');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const still = Boolean(useReducedMotion());

  const [origin, setOrigin] = useState<(PultOrigin & { reveal: Reveal }) | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string> | null>(null);
  /** Погода над Цюрихом — приходит с ответами разделов. */
  const [sky, setSky] = useState<PultSky | null>(null);
  const [loading, setLoading] = useState(false);
  /**
   * Как пульт уходит. Закрыл сам — схлопывается обратно в ядро, из которого
   * вылетел. Ушёл в раздел — растворяется: схлопываться в кнопку, которой на
   * новой странице нет, значило бы показывать дорогу в никуда.
   */
  const [leaving, setLeaving] = useState<'close' | 'nav'>('close');
  /** Раздел выбран, сцена ныряет: остальное гаснет, второй раз не нажать. */
  const [diving, setDiving] = useState(false);
  /** Свет, пока переключатель нажат, а сервер ещё не ответил. */
  const light = useLight(look.light);
  /** Какое небо: считается в момент открытия, по закату над Цюрихом. */
  const [mood, setMood] = useState<Mood>('day');
  /** Заставка поверх сцены: фраза и манера, в которой она появится. */
  const [intro, setIntro] = useState<{ text: string; variant: number } | null>(null);
  const introRef = useRef(false);
  introRef.current = intro !== null;
  const fetchedAt = useRef(0);
  const inflight = useRef(false);
  const field = useRef<HTMLInputElement | null>(null);
  const sheet = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLDivElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const header = useRef<HTMLDivElement | null>(null);
  const dot = useRef<HTMLSpanElement | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const poppedAt = useRef(0);
  /** Куда привёл последний «назад»: чужой «назад» на другую страницу не в счёт. */
  const poppedPath = useRef('');
  /** Отложенный переход после нырка — чтобы Esc в эти 380 мс его отменял. */
  const diveTimer = useRef<number | null>(null);
  const openRef = useRef(false);
  openRef.current = origin !== null;
  /** Вернулись на страницу, откуда шли из пульта, но «назад» ещё не пришёл. */
  const pending = useRef<{ back: Return; until: number } | null>(null);
  const rows = useRef(new Map<string, HTMLLIElement>());
  const followActive = useRef(false);

  const load = useCallback(() => {
    if (inflight.current || Date.now() - fetchedAt.current < FRESH_MS) return;
    inflight.current = true;
    setLoading(true);
    fetch(`/api/pult?locale=${locale}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { answers?: Record<string, string>; sky?: PultSky | null } | null) => {
        if (body?.answers) {
          setAnswers(body.answers);
          setSky(body.sky ?? null);
          fetchedAt.current = Date.now();
        }
      })
      .catch(() => {})
      .finally(() => {
        inflight.current = false;
        setLoading(false);
      });
  }, [locale]);

  const open = origin !== null;

  /** Шрифт темы — отдельным куском и только тому, у кого она надета. */
  const [face, setFace] = useState('');
  useEffect(() => {
    if (look.theme === 'ice') return setFace('');
    let gone = false;
    void import('./pult/fonts').then((m) => !gone && setFace(m.FACE[look.theme]), () => {});
    return () => void (gone = true);
  }, [look.theme]);
  const ids = useMemo(() => [...LIVE.map((p) => p.id), 'dog'], []);

  /** Кнопку вот-вот нажмут: ответы — с сервера, сцена — на видеокарту. */
  const warm = useCallback(() => {
    load();
    stage().warm(look.theme, ids);
  }, [load, look.theme, ids]);

  /** Передумал во время нырка: перехода не будет, и «назад» ему не нужен. */
  const cancelDive = useCallback(() => {
    if (diveTimer.current === null) return;
    window.clearTimeout(diveTimer.current);
    diveTimer.current = null;
    writeReturn(null);
  }, []);

  const close = useCallback(() => {
    cancelDive();
    setIntro(null);
    setOrigin(null);
  }, [cancelDive]);

  useEffect(() => cancelDive, [cancelDive]);

  const endIntro = useCallback(() => setIntro(null), []);

  const show = useCallback(
    (detail: PultOrigin, text = '') => {
      // Уже открыт: второе нажатие на кнопку, пока первое долетало, — ничего.
      // Иначе фокус «возвращался» бы в собственную строку пульта, а набранное
      // стиралось.
      if (openRef.current) return;
      cancelDive();
      returnTo.current = document.activeElement as HTMLElement | null;
      setQuery(text);
      setPicked(null);
      setDiving(false);
      setLeaving('close');
      setMood(moodAt(Date.now()));
      setIntro(detail.epic && epic && !detail.quiet ? claimIntro(epic) : null);
      setOrigin({ ...detail, reveal: revealFrom(detail) });
      load();
    },
    [load, cancelDive, epic]
  );

  // Все пути открыть — одно событие. Плюс клавиатура: `/` вне полей ввода и
  // Ctrl+K (⌘K) откуда угодно — так открываются такие строки везде, и рука
  // уже знает.
  useEffect(() => {
    const onOpen = (e: Event) => show((e as CustomEvent<PultOrigin>).detail);
    const onKey = (e: KeyboardEvent) => {
      if (origin) return;
      const target = e.target as HTMLElement | null;
      const typing =
        !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      // По физической клавише там, где символ врёт: на русской и украинской
      // раскладке клавиша «/» печатает точку, а «K» — «л». На немецкой «/» —
      // это Shift+7, и его ловит сам символ.
      const combo = (e.code === 'KeyK' || e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey);
      const slash = (e.key === '/' || (e.code === 'Slash' && e.key === '.')) && !typing && !e.metaKey && !e.ctrlKey && !e.altKey;
      if (!combo && !slash) return;
      // Открыто другое окно (патчи): пульт встал бы под ним, а фокус ушёл бы в
      // невидимую строку.
      // Своё уходящее окно не в счёт: пока оно доигрывает исчезновение, Ctrl+K
      // иначе уходил бы браузеру, в адресную строку.
      if (document.querySelector('[role="dialog"][aria-modal="true"]:not([data-pult])')) return;
      e.preventDefault();
      openPult(fromDot());
    };
    // «Назад» в браузере. Порядок с эффектом смены страницы ниже не
    // гарантирован: проверено, что Next рисует вернувшуюся страницу раньше,
    // чем `popstate` доходит до слушателей, а при промахе кеша бывает и
    // наоборот. Поэтому обе стороны ждут друг друга: событие отмечает время,
    // а если страница уже сменилась и ждёт — открывает пульт само.
    const onPop = () => {
      poppedAt.current = Date.now();
      poppedPath.current = stripLocale(window.location.pathname);
      const waiting = pending.current;
      pending.current = null;
      if (waiting && Date.now() < waiting.until && poppedPath.current === waiting.back.from) {
        show({ ...fromDot(), quiet: true }, waiting.back.query);
      }
    };
    window.addEventListener(PULT_OPEN, onOpen);
    window.addEventListener(PULT_WARM, warm);
    window.addEventListener('popstate', onPop);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(PULT_OPEN, onOpen);
      window.removeEventListener(PULT_WARM, warm);
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('keydown', onKey);
    };
  }, [origin, warm, show]);

  // Сменилась страница. Ушли в раздел — пульт своё отработал и растворяется.
  // Вернулись «назад» туда, откуда в раздел пришли из пульта, — пульт
  // появляется снова, с тем же текстом: «назад» значит «к предыдущему
  // действию», а предыдущим действием был пульт, а не главная.
  useEffect(() => {
    // «Назад» браузером посреди нырка: переход, на который он шёл, отменён —
    // иначе через 380 мс он увёл бы вперёд, туда, откуда человек только что ушёл.
    // При обычном приходе таймер уже отработал, и здесь ничего не делается.
    cancelDive();
    setLeaving('nav');
    setOrigin(null);
    const back = readReturn();
    if (!back) return;
    if (pathname === back.to) {
      // Пришли. Запоминаем, на какой записи истории: всё, что дальше, — уже
      // своя навигация раздела, и «назад» с неё ведёт не в пульт.
      if (back.depth === undefined) {
        writeReturn({
          ...back,
          depth: window.history.length,
          href: window.location.pathname + window.location.search
        });
      }
      return;
    }
    writeReturn(null);
    if (pathname !== back.from) return;
    if (Date.now() - poppedAt.current < 2000 && poppedPath.current === pathname) {
      // «Назад» пришёл раньше страницы.
      show({ ...fromDot(), quiet: true }, back.query);
    } else {
      // Страница раньше «назад»: ждём событие чуть больше полсекунды. Пришли
      // сюда обычной ссылкой — события не будет, и пульт не всплывёт.
      pending.current = { back, until: Date.now() + 600 };
    }
    // `show` меняется вместе с языком; повод для перезапуска здесь — только
    // смена страницы.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Прокрутка под пультом заперта на `html`, как у окон (`Modal`): на `body`
  // липкая шапка перестаёт липнуть.
  //
  // `useLayoutEffect` и фокус сразу, без задержки: с `useEffect` и фокусом
  // через 30 мс первые ~50 мс пульт уже стоял на экране, а клавиши шли мимо
  // него — набравший «/» и сразу «кал» терял первую букву.
  useLayoutEffect(() => {
    if (!open) {
      // Здесь, а не в уборке ниже: уборка идёт до того, как React возвращает фокус
      // туда, где он был перед перерисовкой, — то есть в закрывающийся пульт.
      returnTo.current?.focus?.();
      returnTo.current = null;
      return;
    }
    const root = document.documentElement;
    const gap = window.innerWidth - root.clientWidth;
    const overflow = root.style.overflow;
    const { paddingRight } = document.body.style;
    root.style.overflow = 'hidden';
    if (gap > 0) document.body.style.paddingRight = `${gap}px`;
    // На телефоне фокус — листу, а не строке: клавиатура закрыла бы половину
    // сцены, а выбирают там прокруткой.
    (window.matchMedia('(hover: hover)').matches ? field : scroller).current?.focus({ preventScroll: true });
    // На окне и в фазе захвата — раньше всех. Esc закрывает только пульт: шторка
    // и чат мопса под ним слушают Esc на документе и закрылись бы тем же
    // нажатием. Tab не уходит под пульт: элемент с aria-modal обещает, что за
    // ним ничего нет, а фокус иначе гулял по невидимым кнопкам страницы.
    const onKeys = (e: KeyboardEvent) => {
      // Любая клавиша во время заставки — дальше, к пульту; буква при этом
      // остаётся в строке поиска. Esc, Enter и пробел — только заставку: закрыть
      // пульт или открыть раздел, не увидев их, — не то, чего хотели.
      if (introRef.current) {
        setIntro(null);
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
        return;
      }
      const box = sheet.current;
      if (e.key !== 'Tab' || !box) return;
      const stops = [...box.querySelectorAll<HTMLElement>('button, input, a[href], [tabindex]:not([tabindex="-1"])')].filter(
        (el) => !el.hasAttribute('disabled')
      );
      if (!stops.length) return;
      const first = stops[0];
      const last = stops[stops.length - 1];
      const at = document.activeElement;
      const inside = !!at && box.contains(at);
      if (e.shiftKey ? !inside || at === first : !inside || at === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener('keydown', onKeys, true);
    return () => {
      window.removeEventListener('keydown', onKeys, true);
      // Под пультом открыто другое окно (фраза дня) — прокрутку держит оно. Нет —
      // отпускаем совсем, даже если пульт застал её запертой: запиравшее окно
      // могло закрыться раньше, и вернуть его «hidden» значило запереть сайт.
      root.style.overflow = document.querySelector('[role="dialog"][aria-modal="true"]:not([data-pult])')
        ? 'hidden'
        : overflow === 'hidden'
          ? ''
          : overflow;
      document.body.style.paddingRight = paddingRight;
    };
  }, [open, close]);

  const bands = useMemo<Band[]>(
    () => [
      ...LIVE.map<Band>((p) => ({
        key: p.id,
        kind: 'place',
        place: p,
        label: tNav(p.labelKey),
        answer: answers?.[p.id],
        here: p.href === pathname,
        terms: termsOf(p)
      })),
      { key: 'dog', kind: 'dog', label: t('dog'), answer: t('dogHint'), here: false, terms: DOG_TERMS }
    ],
    [answers, pathname, tNav, t]
  );

  // Поиск гасит лишнее, а не перестраивает список.
  const q = norm(query);
  const scores = useMemo(() => {
    const out = new Map<string, number>();
    if (!q) return out;
    const variants = [...new Set([q, swapLayout(q), swapLayout(q, UK_SWAP)])];
    for (const band of bands) {
      const s = Math.max(...variants.map((v) => score(band.label, band.terms, band.answer, v)));
      if (s > 0) out.set(band.key, s);
    }
    return out;
  }, [q, bands]);

  // Что можно выбрать стрелками, в порядке на экране: пока что-то набрано,
  // первой стоит строка «спросить мопса».
  const order = useMemo(() => (q ? ['ask', ...bands.map((b) => b.key)] : bands.map((b) => b.key)), [bands, q]);
  const pickable = useMemo(() => order.filter((key) => key === 'ask' || !q || scores.has(key)), [order, q, scores]);

  // Ничего не набрано и не выбрано — не выбрано ничего: сцена просто дышит.
  // Набрано — лучшее совпадение, а не нашлось — мопс.
  const fallback = useMemo(() => {
    if (!q) return null;
    let best = 'ask';
    let top = 0;
    for (const [key, s] of scores) if (s > top) [best, top] = [key, s];
    return best;
  }, [q, scores]);
  const current = picked && pickable.includes(picked) ? picked : fallback;
  const at = current ? order.indexOf(current) : -1;

  // ── Сцена ──────────────────────────────────────────────────────────────────
  /** Какой свет сейчас на самом деле: переключатель сильнее заката. */
  const dark = isPultDark(light, mood);
  const target = current === 'ask' ? ids.length - 1 : current ? ids.indexOf(current) : 0;
  useLayoutEffect(() => {
    if (!open) return;
    stage().set({
      theme: look.theme,
      ids,
      target,
      idle: current === null,
      // Сумерки сцены умеют только во льду и в тумане: дыра и рой в полсвета — грязь.
      night: !dark ? 0 : light !== 'night' && mood === 'dusk' && (look.theme === 'ice' || look.theme === 'hill') ? 0.6 : 1,
      weather: weatherOf(sky, mood === 'blood' && dark),
      still
    });
  }, [open, look.theme, ids, target, current, dark, light, mood, sky, still]);
  useLayoutEffect(() => {
    const into = canvas.current;
    if (!open || !into) return;
    const s = stage();
    s.mount(into, (pale) => {
      // Цвет букв — атрибутом, мимо React: он меняется посреди нырка.
      const el = sheet.current;
      if (!el) return;
      el.dataset.head = pale.head ? 'pale' : 'ink';
      el.dataset.list = pale.list ? 'pale' : 'ink';
    });
    return () => s.unmount();
  }, [open]);

  // ── Слова ──────────────────────────────────────────────────────────────────
  // Выросшее слово отодвигает свой ответ, красная точка едет к нему.
  useLayoutEffect(() => {
    if (!open) return;
    const sizes = order.map((key) => {
      const row = rows.current.get(key);
      const name = row?.querySelector<HTMLElement>('[data-name]');
      return row && name ? { row, width: name.offsetWidth, mid: row.offsetTop + name.offsetTop + name.offsetHeight / 2 } : null;
    });
    sizes.forEach((s, i) => s?.row.style.setProperty('--push', `${(s.width * ((GROW[Math.abs(i - at)] ?? 1) - 1) * (at < 0 ? 0 : 1)).toFixed(1)}px`));
    const here = at >= 0 ? sizes[at] : null;
    if (dot.current) {
      dot.current.toggleAttribute('data-on', Boolean(here));
      if (here) dot.current.style.transform = `translateY(${(here.mid - 5).toFixed(1)}px)`;
    }
  }, [open, order, at, answers]);

  // Стрелки и набор уводят прокрутку к слову; мышь и палец — нет.
  useEffect(() => {
    if (!followActive.current || !current) return;
    followActive.current = false;
    rows.current.get(current)?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  }, [current, still]);

  /** Буквы под курсором приподнимаются волной — только мышью. */
  const wave = (e: React.PointerEvent | null) => {
    const row = current ? rows.current.get(current) : null;
    if (still || !row || (e && e.pointerType !== 'mouse')) return;
    for (const letter of row.querySelectorAll<HTMLElement>('[data-name] i')) {
      if (!e) {
        letter.style.removeProperty('--p');
        continue;
      }
      const box = letter.getBoundingClientRect();
      const far = (e.clientX - box.left - box.width / 2) / 26;
      letter.style.setProperty('--p', Math.exp(-far * far).toFixed(3));
    }
  };

  const phone = () => window.innerWidth <= 640;
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    // Шапка уезжает вместе со списком — кроме телефона, где сцена и шапка стоят.
    const fixed = phone() && look.theme !== 'ice';
    if (header.current) header.current.style.transform = fixed ? '' : `translateY(${-el.scrollTop}px)`;
    if (!phone() || q || followActive.current) return;
    // Конец прокрутки — чуть раньше упора: до самого дна пальцем не дотягивают.
    const k = Math.min(1, el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight * 1.06));
    const key = el.scrollTop < 8 ? null : order[Math.round(k * (order.length - 1))];
    if (key !== picked) setPicked(key ?? null);
  };

  const activate = (key: string | null) => {
    if (!key || diving) return;
    if (key === 'ask' || key === 'dog') {
      close();
      window.dispatchEvent(new CustomEvent<string>(PULT_ASK, { detail: key === 'ask' ? query.trim() : '' }));
      return;
    }
    const band = bands.find((b) => b.key === key);
    if (!band?.place) return;
    if (band.here) {
      close();
      return;
    }
    const href = band.place.href;
    writeReturn({ from: pathname, to: href, query, at: Date.now() });
    if (still) {
      router.push(href);
      return;
    }
    // Ныряем, пока грузится страница: она запрошена заранее, и `DIVE_MS` — это
    // время, которое человек видит движение, а не ждёт сеть.
    setPicked(key);
    setDiving(true);
    stage().go();
    router.prefetch(href);
    diveTimer.current = window.setTimeout(() => {
      diveTimer.current = null;
      router.push(href);
    }, DIVE_MS);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Esc сюда не входит: его слушает весь документ, пока пульт открыт.
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!pickable.length) return;
      const from = pickable.indexOf(current ?? '');
      const down = e.key === 'ArrowDown';
      followActive.current = true;
      setPicked(pickable[from < 0 ? (down ? 0 : pickable.length - 1) : (from + (down ? 1 : -1) + pickable.length) % pickable.length]);
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      activate(current);
    }
  };

  const flip = () => {
    // Сайт под пультом темнеет вместе с ним, сразу: его сейчас не видно.
    const next: Light = dark ? 'day' : 'night';
    turnLight({ light: next });
    void setLight(next);
  };

  const sizeOf = (i: number): React.CSSProperties => {
    if (at < 0) return {};
    const d = i - at;
    const grow = typeof window !== 'undefined' && phone() ? GROW_PHONE : GROW;
    return { '--s': grow[Math.abs(d)] ?? 1, '--y': `${Math.sign(d) * (PART[Math.abs(d)] ?? PART[3])}px` } as React.CSSProperties;
  };
  const rowProps = (key: string, i: number) => ({
    id: `pult-${key}`,
    role: 'option',
    'aria-selected': current === key,
    'data-on': current === key || undefined,
    ref: (el: HTMLLIElement | null) => {
      if (el) rows.current.set(key, el);
      else rows.current.delete(key);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && current !== key && !diving) setPicked(key);
    },
    onClick: () => activate(key),
    className: css.row,
    style: { '--n': i, ...sizeOf(i) } as React.CSSProperties
  });

  return (
    // `custom` на `AnimatePresence`, а не на самом листе: у уходящего элемента
    // пропсы уже не обновить, а как уходить, решается в момент ухода.
    <AnimatePresence custom={leaving}>
      {origin ? (
        <div key="pult" className="fixed inset-0 z-[60]">
          {/* Волна. Красный круг вылетает из ядра чуть раньше листа, и между
              ними пробегает красное кольцо — та же ударная волна, что у
              кнопки, только на этот раз она сносит страницу. */}
          {still || origin.quiet ? null : (
            <motion.div
              aria-hidden="true"
              className="absolute inset-0 bg-reactor"
              custom={leaving}
              variants={{
                from: { clipPath: origin.reveal.button },
                open: { clipPath: origin.reveal.full },
                gone: (how: 'close' | 'nav') =>
                  how === 'nav'
                    ? { opacity: 0, transition: { duration: 0.2 } }
                    : { clipPath: origin.reveal.dot, transition: { duration: 0.3, ease: EASE, delay: 0.06 } }
              }}
              initial="from"
              animate="open"
              exit="gone"
              transition={{ duration: 0.5, ease: EASE }}
            />
          )}

          <motion.div
            ref={sheet}
            data-pult=""
            data-theme={look.theme}
            data-dark={dark || undefined}
            data-go={diving || undefined}
            // До первого кадра сцены — по теме; дальше цвет букв говорит она сама.
            data-head={dark || look.theme === 'hill' ? 'pale' : 'ink'}
            data-list={dark || look.theme === 'hill' || look.theme === 'ice' ? 'pale' : 'ink'}
            role="dialog"
            aria-modal="true"
            aria-label={t('label')}
            className={`absolute inset-0 ${css.sheet} ${face}`}
            custom={leaving}
            variants={{
              from: still ? { opacity: 0 } : { clipPath: origin.reveal.dot },
              open: still ? { opacity: 1 } : { clipPath: origin.reveal.full },
              gone: (how: 'close' | 'nav') =>
                still || how === 'nav'
                  ? { opacity: 0, transition: { duration: how === 'nav' ? 0.2 : 0.12 } }
                  : { clipPath: origin.reveal.dot, transition: { duration: 0.28, ease: EASE } }
            }}
            initial="from"
            // Пока идёт заставка, пульт не раскрывается: сначала величие, потом
            // поисковик. Раскроется из ядра, когда заставка начнёт таять.
            animate={intro ? 'from' : 'open'}
            exit="gone"
            transition={still ? { duration: 0.12 } : { duration: origin.quiet ? 0.42 : 0.56, ease: EASE, delay: origin.quiet ? 0 : 0.08 }}
          >
            <div ref={canvas} aria-hidden="true" className={css.back} />

            <div ref={header} className={css.head}>
              <div className={css.ask}>
                <input
                  ref={field}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPicked(null);
                    followActive.current = true;
                  }}
                  onKeyDown={onKeyDown}
                  placeholder={t('placeholder')}
                  role="combobox"
                  aria-expanded="true"
                  aria-controls="pult-list"
                  aria-autocomplete="list"
                  aria-activedescendant={current ? `pult-${current}` : undefined}
                  aria-label={t('label')}
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                />
              </div>
            </div>

            <div ref={scroller} tabIndex={-1} onScroll={onScroll} onKeyDown={(e) => e.target === scroller.current && onKeyDown(e)} className={css.scroll}>
              <div className={css.nav}>
                <span ref={dot} aria-hidden="true" className={css.dot} />
                <ul id="pult-list" role="listbox" aria-label={t('label')} className={css.list} onPointerMove={wave} onPointerLeave={() => wave(null)}>
                  {order.map((key, i) => {
                    if (key === 'ask') {
                      return (
                        <li key={key} {...rowProps(key, i)}>
                          <span data-name="" className={css.name}>
                            <Word text={t('ask')} seed={97} />
                          </span>
                          <span className={css.answer}>«{query.trim()}» ↵</span>
                        </li>
                      );
                    }
                    const band = bands[i - (q ? 1 : 0)];
                    return (
                      <li key={key} {...rowProps(key, i)} data-off={(q !== '' && !scores.has(key)) || undefined}>
                        <span data-name="" className={css.name}>
                          <Word text={band.label} seed={i + band.label.length} />
                        </span>
                        <span className={css.answer}>
                          {band.here ? <span className={css.here}>{t('here')}</span> : null}
                          {band.here && band.answer ? ' · ' : null}
                          {band.answer ? (
                            <span key={band.answer} className="animate-rise-in">
                              {band.answer}
                            </span>
                          ) : loading && band.key !== 'profile' ? (
                            '…'
                          ) : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <p className={css.soon}>{t('soonList', { names: SOON.map((p) => tNav(p.labelKey)).join(', ') })}</p>
              </div>
            </div>

            <div className={css.tools}>
              {look.toggle ? (
                <button type="button" onClick={flip} aria-label={dark ? t('toDay') : t('toNight')}>
                  {dark ? t('day') : t('night')}
                </button>
              ) : null}
              <button type="button" onClick={close} aria-label={t('close')} className={css.close}>
                <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                  <path d="M5 5l14 14M19 5L5 19" />
                </svg>
              </button>
            </div>
            <p className={css.keys}>{t('keys')}</p>
          </motion.div>

          {/* Заставка — поверх всего, и красной волны тоже: волна уходит под неё,
              а сцена под ней уже собрана к тому времени, как она растает. */}
          <AnimatePresence>
            {intro ? (
              <EpicIntro
                key="intro"
                text={intro.text}
                variant={intro.variant}
                dark={mood !== 'day'}
                still={still}
                onDone={endIntro}
              />
            ) : null}
          </AnimatePresence>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
