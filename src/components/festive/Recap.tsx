'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, m as motion, useReducedMotion } from 'framer-motion';

import { MemberAvatar } from '@/components/profile/MemberAvatar';
import type { RecapPayload, RecapPoster, RecapSlide, RecapTone } from '@/lib/recap-types';
import css from './festive.module.css';
import { MorozPug } from './MorozPug';
import { Flakes } from './Snowfall';
import { Drifts } from './YardArt';

/**
 * «Итоги года» во весь экран — карточками, как сторис.
 *
 * Листает себя сам, шесть-десять секунд на карточку: сколько на ней читать,
 * столько и стоит. Тап справа или свайп влево — дальше, слева или вправо —
 * назад, держишь — пауза; стрелки, пробел и Esc — то же с клавиатуры. Таймер —
 * сама полоска сверху: доехала (`animationend`) — следующая, на паузе стоит и
 * она. Последняя карточка, сводка, ждёт: её скринят.
 *
 * Просили меньше движения — сам не листается и ничего не выезжает: карточки те
 * же, листает человек. Числа докручиваются прямо в DOM, а скринридеру отдаётся
 * готовое.
 */

const TONE: Record<RecapTone, string> = {
  night: 'bg-ink',
  velvet: 'bg-curtain',
  wine: 'bg-curtain-deep',
  fir: 'bg-fir',
  sky: 'bg-accent',
  dusk: 'bg-deep'
};

/** Держит дольше — это пауза, а не нажатие. */
const HOLD_MS = 260;
/** Палец съехал дальше — это уже не нажатие, а прокрутка длинной карточки. */
const SLIP = 12;
/** Увёл вбок дальше — свайп, сколько бы ни держал. */
const SWIPE = 44;

/** Сколько слайд стоит: пять секунд на заголовок и по чуть-чуть за каждую строку. */
function secondsOf(slide: RecapSlide): number {
  const rows = (slide.lines?.length ?? 0) * 1.6 + (slide.bars?.length ?? 0) * 0.7 + (slide.steps?.length ?? 0) * 0.35 + (slide.pug ? 1.6 : 0);
  return Math.min(13, 4.6 + rows);
}

export function Recap({ payload, locale, onClose }: { payload: RecapPayload; locale: string; onClose: () => void }) {
  const { slides, words } = payload;
  const still = Boolean(useReducedMotion());
  // Куда листнули, помнится вместе с карточкой: оттуда она и въезжает.
  const [{ at, way }, setPlace] = useState({ at: 0, way: 1 });
  // Две паузы порознь: кнопкой — пока не нажмут снова, пальцем — пока держат.
  const [stopped, setStopped] = useState(false);
  const [held, setHeld] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; at: number } | null>(null);
  const slide = slides[at];
  const last = at === slides.length - 1;
  const paused = stopped || held;

  const go = useCallback((step: number) => setPlace((now) => ({ at: Math.min(slides.length - 1, Math.max(0, now.at + step)), way: step })), [slides.length]);

  // Прокрутка заперта на `html`, фокус внутри окна и из него не выходит.
  useLayoutEffect(() => {
    const html = document.documentElement;
    const was = html.style.overflow;
    html.style.overflow = 'hidden';
    root.current?.focus({ preventScroll: true });
    return () => {
      html.style.overflow = was;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const onButton = event.target instanceof HTMLElement && event.target.closest('button');
      if (event.key === 'Escape') onClose();
      else if (event.key === 'ArrowRight') go(1);
      else if (event.key === 'ArrowLeft') go(-1);
      else if (event.key === ' ' && !onButton) go(1);
      else if (event.key === 'Tab') {
        const all = [...(root.current?.querySelectorAll<HTMLElement>('button') ?? [])];
        if (all.length === 0) return;
        const here = all.indexOf(document.activeElement as HTMLElement);
        all[(here + (event.shiftKey ? -1 : 1) + all.length) % all.length].focus();
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [go, onClose]);

  // Ушёл в другую вкладку — слайды не убегают без него.
  useEffect(() => {
    const onHide = () => setHeld(document.hidden);
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  const onDown = (event: React.PointerEvent) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
    press.current = { x: event.clientX, y: event.clientY, at: performance.now() };
    setHeld(true);
  };
  const onUp = (event: React.PointerEvent) => {
    const start = press.current;
    press.current = null;
    setHeld(false);
    if (!start) return;
    const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > 1.5 * Math.abs(dy)) return go(dx < 0 ? 1 : -1);
    if (performance.now() - start.at > HOLD_MS || Math.hypot(dx, dy) > SLIP) return;
    go(event.clientX < window.innerWidth * 0.32 ? -1 : 1);
  };
  const onCancel = () => {
    press.current = null;
    setHeld(false);
  };

  return (
    <div
      ref={root}
      data-day=""
      role="dialog"
      aria-modal="true"
      aria-label={words.dialog}
      tabIndex={-1}
      className="fixed inset-0 z-[80] select-none overflow-hidden bg-ink text-surface outline-none"
      // Вбок листает окно, а не браузер; вниз — браузер: длинная карточка прокручивается.
      style={{ touchAction: 'pan-y', WebkitTouchCallout: 'none' }}
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerCancel={onCancel}
      onContextMenu={(event) => event.preventDefault()}
    >
      <AnimatePresence initial={false}>
        <motion.section
          key={slide.id}
          aria-label={`${at + 1} / ${slides.length}`}
          className={`absolute inset-0 ${TONE[slide.tone]}`}
          initial={still ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={still ? undefined : { opacity: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        >
          <Shapes turn={at} still={still} />
          {slide.cover || slide.poster ? <Flakes className={css.flurry} /> : null}
          <motion.div
            className="absolute inset-0"
            initial={still ? false : { x: way * 56 }}
            animate={{ x: 0 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          >
            <Slide slide={slide} locale={locale} still={still} hint={words.hint} />
          </motion.div>
        </motion.section>
      </AnimatePresence>

      {/* Полоски, пауза и крестик — поверх всех слайдов. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6">
        <div aria-hidden="true" className="flex gap-1.5">
          {slides.map((s, i) => (
            <span key={s.id} className="h-1 flex-1 overflow-hidden rounded-full bg-surface/25">
              {i < at || (i === at && (still || last)) ? <span className="block h-full w-full bg-surface" /> : null}
              {i === at && !still && !last ? (
                <span
                  key={at}
                  data-paused={paused}
                  className={`block h-full w-full bg-surface ${css.fill}`}
                  style={{ '--slide-time': `${secondsOf(slide)}s` } as React.CSSProperties}
                  onAnimationEnd={() => go(1)}
                />
              ) : null}
            </span>
          ))}
        </div>
        <div className="mt-2 flex justify-end gap-1">
          {last ? (
            <Round label={words.again} onClick={() => setPlace({ at: 0, way: -1 })}>
              <path d="M6.2 9.2A7 7 0 1 1 5 13M6 4.8v4.6h4.6" />
            </Round>
          ) : still ? null : (
            <Round label={stopped ? words.play : words.pause} onClick={() => setStopped((v) => !v)}>
              {stopped ? <path d="M9 6.5v11l9-5.5z" fill="currentColor" /> : <path d="M9 6.5v11M15 6.5v11" />}
            </Round>
          )}
          <Round label={words.close} onClick={onClose}>
            <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
          </Round>
        </div>
      </div>

      {/* Стрелки — тем, у кого мышь или клавиатура; палец листает и так. */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 justify-between px-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:inset-y-0 sm:flex sm:items-center sm:px-6 sm:pb-0 ${
          // На сводке внизу пожелание и мопс: на телефоне стрелке там не место.
          last ? 'hidden' : 'flex'
        }`}
      >
        <Round label={words.prev} onClick={() => go(-1)} hidden={at === 0}>
          <path d="M14.5 5.5 8 12l6.5 6.5" />
        </Round>
        <Round label={words.next} onClick={() => go(1)} hidden={last}>
          <path d="M9.5 5.5 16 12l-6.5 6.5" />
        </Round>
      </div>
    </div>
  );
}

function Round({ label, onClick, hidden = false, children }: { label: string; onClick: () => void; hidden?: boolean; children: React.ReactNode }) {
  if (hidden) return <span className="h-11 w-11" />;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="pointer-events-auto grid h-11 w-11 place-items-center rounded-full text-surface/80 transition-colors duration-180 hover:bg-surface/15 hover:text-surface focus-visible:outline-surface"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </button>
  );
}

/** Фон: крупные плоские фигуры, на каждом слайде — по-своему. */
function Shapes({ turn, still }: { turn: number; still: boolean }) {
  const side = turn % 2 === 0;
  return (
    <motion.div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      initial={still ? false : { rotate: side ? -9 : 9, scale: 0.92 }}
      animate={{ rotate: 0, scale: 1 }}
      transition={{ duration: 1.5, ease: [0.22, 1, 0.36, 1] }}
    >
      <span className={`absolute h-[92vmin] w-[92vmin] rounded-full bg-surface/[0.06] ${side ? '-right-[26vmin] -top-[22vmin]' : '-left-[30vmin] -top-[14vmin]'}`} />
      <span className={`absolute h-[62vmin] w-[62vmin] rounded-full border-[7vmin] border-surface/[0.06] ${side ? '-bottom-[18vmin] -left-[18vmin]' : '-bottom-[20vmin] -right-[14vmin]'}`} />
    </motion.div>
  );
}

type Rise = () => object;

function Slide({ slide, locale, still, hint }: { slide: RecapSlide; locale: string; still: boolean; hint: string }) {
  // Строки въезжают по очереди, сверху вниз. На сводке их вдвое больше — там чаще.
  let order = 0;
  const gap = slide.poster ? 0.035 : 0.07;
  const rise: Rise = () => {
    const delay = 0.12 + gap * order++;
    return still ? {} : { initial: { opacity: 0, y: 26 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] as const } };
  };

  return (
    <div className="absolute inset-0 touch-pan-y overflow-y-auto overscroll-contain">
      {slide.cover || slide.poster ? (
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[24vh] min-h-[8rem]">
          <Drifts className="h-full w-full" />
        </div>
      ) : null}
      {slide.poster ? (
        <Poster slide={slide} poster={slide.poster} rise={rise} />
      ) : (
        <div
          className={`relative mx-auto flex min-h-full w-full max-w-3xl flex-col px-6 pt-20 sm:px-16 sm:pt-24 ${
            slide.cover ? 'items-center justify-between pb-[max(2vh,env(safe-area-inset-bottom))] text-center' : 'justify-center pb-14 sm:pb-16'
          }`}
        >
          <div>
            <motion.p {...rise()} className="text-sm font-medium tracking-[0.12em] text-surface/75">
              {slide.label}
            </motion.p>
            {slide.big ? (
              <motion.p {...rise()} className={`mt-1 font-bold leading-[0.95] tracking-tight ${slide.steps ? 'text-[clamp(3.75rem,18vw,8rem)]' : 'text-[clamp(4.5rem,24vw,11rem)]'}`}>
                <CountUp value={slide.big.value} text={slide.big.text} locale={locale} still={still} />
              </motion.p>
            ) : null}
            <motion.h2
              {...rise()}
              className={
                slide.big
                  ? 'mt-2 text-[clamp(1.4rem,5.6vw,2.4rem)] font-semibold leading-tight'
                  : 'mt-2 text-[clamp(2.6rem,12vw,6rem)] font-bold leading-none tracking-tight'
              }
            >
              {slide.title}
            </motion.h2>

            {slide.bars?.length ? (
              <ul className="mt-5 flex flex-col gap-2.5 sm:mt-8 sm:gap-3">
                {slide.bars.map((bar, i) => (
                  <motion.li key={bar.label} {...rise()} className="flex items-center gap-3">
                    {bar.person ? <MemberAvatar preset={bar.person.avatarPreset} displayName={bar.person.name} className="h-9 w-9 text-ink" /> : null}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3 text-[0.9375rem] sm:text-base">
                        <span className="truncate font-semibold">{bar.label}</span>
                        <span className="shrink-0 tabular-nums text-surface/80">{bar.text}</span>
                      </span>
                      <span aria-hidden="true" className="mt-1.5 block h-2 overflow-hidden rounded-full bg-surface/15">
                        <motion.span
                          className="block h-full origin-left rounded-full bg-surface"
                          initial={still ? false : { scaleX: 0 }}
                          animate={{ scaleX: Math.max(0.015, bar.share) }}
                          transition={{ duration: 0.9, delay: 0.45 + i * 0.1, ease: [0.22, 1, 0.36, 1] }}
                        />
                      </span>
                    </span>
                  </motion.li>
                ))}
              </ul>
            ) : null}

            {slide.steps?.length ? (
              <ol className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 sm:mt-7 sm:grid-cols-3 sm:gap-y-4">
                {slide.steps.map((step) => (
                  <motion.li key={step.what} {...rise()} className="border-t-2 border-surface/30 pt-1.5">
                    <span className="block text-xs tabular-nums text-surface/75">{step.when}</span>
                    <span className="block text-base font-semibold leading-snug sm:text-xl">{step.what}</span>
                  </motion.li>
                ))}
              </ol>
            ) : null}

            {slide.lines?.length ? (
              <div className={`mt-5 flex flex-col gap-1.5 sm:mt-7 sm:gap-2 ${slide.cover ? 'items-center' : ''}`}>
                {slide.lines.map((line) => (
                  <motion.p key={line} {...rise()} className="max-w-[34rem] text-base leading-snug text-surface/85 sm:text-xl">
                    {line}
                  </motion.p>
                ))}
              </div>
            ) : null}

            {slide.pug ? (
              <motion.div {...rise()} className="mt-4 flex items-center gap-3 sm:mt-8">
                <span aria-hidden="true" className="h-14 w-14 shrink-0 overflow-hidden rounded-full bg-surface/15 sm:h-16 sm:w-16">
                  <MorozPug happy={false} close className="h-full w-full" />
                </span>
                <p className="rounded-block bg-surface px-4 py-2.5 text-[0.9375rem] font-medium leading-snug text-ink sm:text-base">{slide.pug}</p>
              </motion.div>
            ) : null}
          </div>

          {slide.cover ? (
            <>
              <motion.div {...rise()} className="flex min-h-0 flex-1 items-end justify-center pt-6">
                <MorozPug happy={false} className="h-[min(44vh,22rem)] w-auto" />
              </motion.div>
              <motion.p {...rise()} className="mt-5 max-w-[17rem] text-balance text-sm font-medium leading-snug text-ink/70 sm:max-w-none">
                {hint}
              </motion.p>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}

/**
 * Сводка: всё на одной карточке, чтобы хватило одного скриншота, — числа, титул
 * каждому, мопс и пожелание. На телефоне заголовок стоит вровень с крестиком:
 * четверо с титулами и мопс входят в экран без прокрутки.
 */
function Poster({ slide, poster, rise }: { slide: RecapSlide; poster: RecapPoster; rise: Rise }) {
  return (
    <div className="relative mx-auto flex min-h-full w-full max-w-5xl flex-col px-5 pb-3 pt-8 sm:px-20 sm:pb-6 sm:pt-16">
      <motion.p {...rise()} className="text-sm font-medium tracking-[0.12em] text-surface/75">
        {slide.label}
      </motion.p>
      <motion.h2 {...rise()} className="text-[clamp(2.4rem,11vw,5.5rem)] font-bold leading-[1.05] tracking-tight">
        {slide.title}
      </motion.h2>

      <ul className="mt-3 grid grid-cols-3 gap-2 sm:mt-6 sm:gap-3 lg:grid-cols-6">
        {poster.cells.map((c) => (
          <motion.li key={c.label} {...rise()} className="rounded-block bg-surface/10 px-3 py-2.5 sm:px-4 sm:py-4">
            <span className="block text-2xl font-bold leading-none tracking-tight sm:text-4xl">{c.value}</span>
            <span className="mt-1.5 block text-xs leading-tight text-surface/80 sm:text-sm">{c.label}</span>
          </motion.li>
        ))}
      </ul>

      <ul className="mt-2 grid gap-1.5 sm:mt-3 sm:grid-cols-2 sm:gap-3">
        {poster.awards.map((a) => (
          <motion.li key={a.person.name} {...rise()} className="flex items-center gap-3 rounded-block bg-surface/10 px-3 py-1 sm:px-4 sm:py-3">
            <MemberAvatar preset={a.person.avatarPreset} displayName={a.person.name} className="h-8 w-8 shrink-0 text-ink sm:h-12 sm:w-12" />
            <span className="min-w-0">
              <span className="block truncate text-xs leading-tight text-surface/75 sm:text-sm">{a.person.name}</span>
              <span className="block truncate text-base font-bold leading-tight text-curtain-gold sm:text-xl">{a.title}</span>
            </span>
          </motion.li>
        ))}
      </ul>

      <div className="mt-auto flex items-end justify-between gap-3 pt-2">
        <motion.div {...rise()} className="min-w-0 pb-1 sm:pb-3">
          {slide.pug ? <p className="w-fit max-w-[22rem] rounded-block border-2 sm:max-w-[30rem] border-ink bg-surface px-3.5 py-2 text-sm font-medium leading-snug text-ink sm:px-4 sm:py-2.5 sm:text-base">{slide.pug}</p> : null}
          <p className="mt-2 text-xl font-bold leading-tight text-ink sm:text-3xl">{poster.wish}</p>
        </motion.div>
        <motion.div {...rise()} className="shrink-0">
          <MorozPug happy className="h-[min(24vh,11rem)] w-auto sm:h-[min(34vh,17rem)]" />
        </motion.div>
      </div>
    </div>
  );
}

/** Число докручивается от нуля прямо в DOM; скринридер слышит сразу готовое. */
function CountUp({ value, text, locale, still }: { value: number; text: string; locale: string; still: boolean }) {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!node || still) return;
    const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    const run = animate(0, value, {
      duration: 1.5,
      delay: 0.2,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (now) => {
        node.textContent = format.format(now);
      },
      onComplete: () => {
        node.textContent = text;
      }
    });
    return () => run.stop();
  }, [value, text, locale, still]);
  return (
    <>
      <span ref={el} aria-hidden="true">
        {still ? text : '0'}
      </span>
      <span className="sr-only">{text}</span>
    </>
  );
}
