'use client';

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

import { CINEMA_TABS as TABS, type CinemaTab } from '@/lib/cinema/keys';
import { TAB } from './styles';
import { CinemaLockup, MarqueeDecor } from './CinemaMarquee';

/**
 * Кино: четыре вкладки — профиль, лента, афиша кинотеатров, импорт.
 * Открывается на ленте; вкладка — в адресе (`?tab=`), как у зала, только
 * меняется без перехода: все три уже на странице и держат своё состояние
 * (место в ленте, идущий импорт).
 *
 * Между вкладками — смахиванием вбок, как в тиктоке, или кнопками сверху.
 * Смахивание — по отпусканию пальца, без панели, тянущейся за ним: так оно
 * не спорит с прокруткой ленты вниз и с кнопками на карточке.
 *
 * Пока открыта лента, у `<html>` стоит `data-cinema-feed`: прокрутка окна
 * щёлкает по карточкам (globals.css). Высоты шапки сайта и полосы вкладок
 * меряются и лежат в переменных — по ним карточка встаёт ровно под вкладки.
 */

const TabContext = createContext<{ tab: CinemaTab; setTab: (tab: CinemaTab) => void }>({ tab: 'feed', setTab: () => undefined });
export const useCinemaTab = () => useContext(TabContext);

/** Смахивание: дальше по горизонтали, чем по вертикали вдвое, и быстрее этого. */
const SWIPE_PX = 64;
const SWIPE_MS = 650;

export function CinemaApp({
  initialTab,
  profile,
  feed,
  afisha,
  importer,
  attribution
}: {
  initialTab: CinemaTab;
  profile: React.ReactNode;
  feed: React.ReactNode;
  afisha: React.ReactNode;
  importer: React.ReactNode;
  attribution: string;
}) {
  const t = useTranslations('cinema');
  const [tab, setTabState] = useState<CinemaTab>(initialTab);
  // Въезжает вкладка только при переключении: на первой загрузке раздел уже на месте.
  const [from, setFrom] = useState(0);
  const root = useRef<HTMLDivElement | null>(null);
  const bar = useRef<HTMLDivElement | null>(null);
  const scrolls = useRef<Partial<Record<CinemaTab, number>>>({});
  const press = useRef<{ x: number; y: number; at: number } | null>(null);

  const setTab = useCallback(
    (next: CinemaTab) => {
      if (next === tab) return;
      scrolls.current[tab] = window.scrollY;
      setFrom(TABS.indexOf(next) > TABS.indexOf(tab) ? 1 : -1);
      setTabState(next);
      const url = new URL(window.location.href);
      if (next === 'feed') url.searchParams.delete('tab');
      else url.searchParams.set('tab', next);
      window.history.replaceState(null, '', url);
    },
    [tab]
  );

  // Шапка сайта и вкладки: их высоты — в переменные, по ним считаются карточки.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const header = document.querySelector('header')?.getBoundingClientRect().height ?? 69;
      el.style.setProperty('--cinema-top', `${Math.round(header)}px`);
      el.style.setProperty('--cinema-tabs', `${Math.round(bar.current?.getBoundingClientRect().height ?? 52)}px`);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Щелчки по карточкам — только на ленте; ушли с неё — прокрутка обычная.
  // Место на вкладке помнится: вернулся в ленту — та же карточка.
  useEffect(() => {
    const html = document.documentElement;
    if (tab === 'feed') html.setAttribute('data-cinema-feed', '');
    else html.removeAttribute('data-cinema-feed');
    const y = scrolls.current[tab] ?? 0;
    window.requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior }));
    return () => html.removeAttribute('data-cinema-feed');
  }, [tab]);

  const onPointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (e.pointerType === 'mouse' || target.closest('input, textarea, select, [data-no-swipe]')) return;
    press.current = { x: e.clientX, y: e.clientY, at: performance.now() };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const start = press.current;
    press.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (performance.now() - start.at > SWIPE_MS || Math.abs(dx) < SWIPE_PX || Math.abs(dx) < 2 * Math.abs(dy)) return;
    const next = TABS[TABS.indexOf(tab) + (dx < 0 ? 1 : -1)];
    if (next) setTab(next);
  };

  const panes: Record<CinemaTab, React.ReactNode> = { profile, feed, afisha, import: importer };

  return (
    <TabContext.Provider value={{ tab, setTab }}>
      <div
        ref={root}
        className="flex flex-1 flex-col"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (press.current = null)}
      >
        {/* Шапка раздела — как у зала: мопс раздела в круге и крупное
            название, чтобы было видно, где ты (NellleT, 16 декабря 2026). В
            ленте она — первая остановка прокрутки: при входе видна, дальше
            уезжает, и карточки встают под вкладки. */}
        <header
          className="mx-auto w-full max-w-6xl snap-start px-4 pt-4 sm:px-6 lg:px-8"
          style={{ scrollMarginTop: 'var(--cinema-top, 69px)' }}
        >
          {/* Вывеска кинотеатра: бархат, золото, лучи и бегущие лампочки
              (`CinemaMarquee`), мопс-киношник — в золотом медальоне. */}
          <div
            className="relative flex items-center gap-3 overflow-hidden rounded-block border-2 border-curtain-gold/80 px-4 pb-5 pt-6 sm:gap-6 sm:px-8 sm:pb-6 sm:pt-7"
            style={{ backgroundImage: 'linear-gradient(180deg, rgb(var(--curtain-deep)) 0%, rgb(var(--curtain-deep)) 55%, rgb(var(--curtain) / 0.85) 100%)' }}
          >
            <MarqueeDecor />
            <span className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full border-[3px] border-curtain-gold bg-curtain-deep sm:h-24 sm:w-24">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/assets/podshar-cinema.webp" alt="" width={96} height={96} className="h-full w-full object-cover" draggable={false} />
            </span>
            <div className="relative flex min-w-0 flex-1 flex-col items-center">
              <h1 aria-label={t('title')} className="w-full max-w-md">
                <CinemaLockup title={t('title')} />
              </h1>
              <p className="mt-2 text-center text-sm text-curtain-gold/75">{t('lead')}</p>
            </div>
          </div>
        </header>

        <div
          ref={bar}
          className="sticky z-20 flex justify-center border-b border-rule-soft bg-canvas px-3 py-2"
          style={{ top: 'var(--cinema-top, 69px)' }}
        >
          {/* Отдельные таблетки с воздухом между ними, а не одна плитка: слипшиеся
              вкладки на десктопе смотрелись тесно (NellleT, 15 декабря 2026). */}
          <div role="tablist" aria-label={t('tabsLabel')} className="flex w-full max-w-md justify-between gap-2 sm:max-w-lg sm:justify-center sm:gap-6">
            {TABS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`cinema-tab-${key}`}
                aria-selected={tab === key}
                aria-controls={`cinema-pane-${key}`}
                onClick={() => setTab(key)}
                className={`${TAB} flex-1 sm:flex-none sm:px-8 ${tab === key ? 'bg-ink text-surface' : 'bg-sunk text-ink hover:bg-rule-soft'}`}
              >
                {t(`tabs.${key}`)}
              </button>
            ))}
          </div>
        </div>

        {TABS.map((key) => (
          <section
            key={key}
            id={`cinema-pane-${key}`}
            role="tabpanel"
            aria-labelledby={`cinema-tab-${key}`}
            hidden={tab !== key}
            className={tab === key ? `${from ? 'cinema-in ' : ''}flex flex-1 flex-col` : undefined}
            style={{ '--from': `${from * 28}px` } as React.CSSProperties}
          >
            {panes[key]}
          </section>
        ))}

        {tab !== 'feed' ? <p className="ps-label mx-auto max-w-6xl px-4 pb-6 pt-2 text-center normal-case text-ink-faint">{attribution}</p> : null}
      </div>
    </TabContext.Provider>
  );
}
