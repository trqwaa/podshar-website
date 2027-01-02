'use client';

import { useEffect, useRef, useState, useTransition, type CSSProperties, type RefObject } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFormatter, useTranslations } from 'next-intl';

import { useRouter } from '@/i18n/routing';
import { turnLight, useLight } from '@/lib/light';
import { setLight, takeTheme, takeToggle, wearTheme } from '@/lib/shop/actions';
import { THEMES, isNight, type PultTheme, type ShopTheme } from '@/lib/shop/catalog';
import type { ShopState } from '@/lib/shop/data';
import type { ShopResult } from '@/lib/shop/write';
import { moodAt } from '@/lib/sun';
import { openPult, warmPult } from '../Pult';
import { FACE } from '../pult/fonts';
import { Show } from './Show';
import { STILL, type Live } from './live';
import css from './shop.module.css';

const RULES = ['goal', 'count', 'ball', 'theme'] as const;

/**
 * Магазин: штанга, шар, три темы и переключатель. Ни карточек, ни рамок — те же
 * большие слова поверх сцен, что и в пульте: так будет выглядеть весь сайт
 * (владелец, 2 января 2027).
 *
 * Штанга и шар показывают одно и то же: штанга — сколько подняли, шар — что за
 * это дадут. Шар у каждого свой; отдал за тему — пустой.
 */
export function Shop({ state }: { state: ShopState }) {
  const t = useTranslations('shop');
  const format = useFormatter();
  const router = useRouter();
  const [busy, start] = useTransition();
  const [at, setAt] = useState<ShopTheme>(state.owned ?? THEMES[0]);
  /** Первое нажатие спрашивает, второе берёт: вернуть тему нельзя. */
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Чью долю подсветить в штанге: навели, дошли клавишей или ткнули. */
  const [hot, setHot] = useState(-1);
  const [demo, setDemo] = useState(false);
  const swipe = useRef<number | null>(null);
  const still = Boolean(useReducedMotion());

  // Переключатель. Чужой показывает себя сам, пока его не тронули, и темнит одну
  // свою полосу; свой — настоящий, он гасит весь сайт.
  const own = state.look.toggle;
  const light = useLight(state.look.light);
  const [real, setReal] = useState(light === 'night');
  useEffect(() => setReal(isNight(light, moodAt(Date.now()))), [light]);
  const night = own ? real : demo;
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (own || touched || still) return;
    const timer = setInterval(() => setDemo((v) => !v), 5200);
    return () => clearInterval(timer);
  }, [own, touched, still]);
  const flip = (e: React.MouseEvent) => {
    setTouched(true);
    if (!own) return setDemo(!demo);
    const next = night ? 'day' : 'night';
    const box = e.currentTarget.getBoundingClientRect();
    turnLight({ light: next, x: e.clientX || box.x + box.width / 2, y: e.clientY || box.y + box.height / 2 });
    void setLight(next);
  };

  const open = state.phase === 'open';
  const ball = state.reached && !state.owned;
  const share = Math.min(1, state.total / state.goal);
  const kg = (n: number) => format.number(n, { maximumFractionDigits: 0 });

  // Сцены читают это каждый кадр. Шар и штанга расходятся, когда шар потрачен.
  const bar = useRef<Live>({ ...STILL });
  const ticket = useRef<Live>({ ...STILL });
  const lamp = useRef<Live>({ ...STILL });
  useEffect(() => {
    let sum = 0;
    const cut = state.people.map((p) => (sum += p.kg) / Math.max(1, state.total));
    Object.assign(bar.current, { level: share, lit: state.reached, cut, hot });
    Object.assign(ticket.current, { level: state.owned ? 0 : share, lit: ball && open });
    lamp.current.night = night;
    bar.current.night = own && night;
  }, [state, share, ball, open, hot, night, own]);


  const run = (work: () => Promise<ShopResult>) =>
    start(async () => {
      setError(null);
      const done = await work().catch((): ShopResult => ({ error: 'bad' }));
      setSure(false);
      if ('error' in done) setError(t(`errors.${done.error}`));
      // Раскладка перечитывает, что надето: пульт узнаёт о новой теме сразу.
      router.refresh();
    });

  const show = (theme: ShopTheme) => {
    setSure(false);
    setError(null);
    setAt(theme);
  };
  const beside = (step: number) => THEMES[(THEMES.indexOf(at) + step + THEMES.length) % THEMES.length];

  const wear = (theme: PultTheme) => run(() => wearTheme(theme));
  const look = (e: React.MouseEvent) => openPult({ x: e.clientX || window.innerWidth / 2, y: e.clientY || window.innerHeight / 2, r: 8 });

  return (
    <div className={css.shop}>
      {/* ── Штанга и шар ────────────────────────────────────────────────── */}
      <section className={css.hero}>
        <div className={css.top}>
          <h1 className={css.title}>{t('title')}</h1>
          <p className={css.small}>{open ? t('until', { n: state.days }) : t(state.phase)}</p>
        </div>

        <p className={css.number}>
          <Count value={state.total} live={bar} still={still} /> <span>{t('kg')}</span>
        </p>
        {ball && open ? (
          // Полный шар не стоит на месте: прыгает и зовёт выбирать.
          <button
            type="button"
            className={css.ball}
            data-full=""
            onAnimationIteration={() => void ticket.current.poke++}
            onClick={() => document.getElementById('themes')?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })}
          >
            <Show kind="ball" live={ticket} className="h-full w-full" />
            <span>{t('pick')}</span>
          </button>
        ) : (
          <div className={css.ball} onPointerDown={() => void ticket.current.poke++}>
            <Show kind="ball" live={ticket} className="h-full w-full" />
          </div>
        )}

        <div
          role="progressbar"
          aria-label={t('progress')}
          aria-valuemin={0}
          aria-valuemax={state.goal}
          aria-valuenow={Math.min(state.goal, state.total)}
          className={css.bar}
          onPointerDown={() => void bar.current.poke++}
        >
          <Show kind="bar" live={bar} className="h-full w-full" />
        </div>

        <div className={css.under}>
          <p className={css.goal}>{!open ? t('final') : state.reached ? t('reached') : t('left', { goal: kg(state.goal), left: kg(state.goal - state.total) })}</p>
          <ul className={css.people}>
            {state.people.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button"
                  data-on={hot === i || undefined}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setHot(i)}
                  onPointerLeave={(e) => e.pointerType === 'mouse' && setHot(-1)}
                  onFocus={(e) => e.currentTarget.matches(':focus-visible') && setHot(i)}
                  onBlur={() => setHot(-1)}
                  onClick={() => setHot(i)}
                >
                  {p.name} <span>{kg(p.kg)}</span>
                </button>
              </li>
            ))}
          </ul>
          {/* Правила — листок поверх страницы, а не абзацы на ней: просьба владельца. */}
          <button type="button" popoverTarget="shop-rules" className={css.rules}>
            {t('rules.title')}
          </button>
          <div id="shop-rules" popover="auto" role="dialog" aria-label={t('rules.title')} data-day="" className={css.note}>
            <ol>
              {RULES.map((id) => (
                <li key={id}>{t(`rules.${id}`, { goal: kg(state.goal) })}</li>
              ))}
            </ol>
            <p>{t('rules.small')}</p>
            <button type="button" popoverTarget="shop-rules" popoverTargetAction="hide">
              {t('rules.ok')}
            </button>
          </div>
        </div>
      </section>

      {/* ── Темы ────────────────────────────────────────────────────────── */}
      <section
        id="themes"
        aria-label={t('themes')}
        className={css.stage}
        onPointerDown={(e) => (swipe.current = e.pointerType === 'mouse' ? null : e.clientX)}
        onPointerUp={(e) => {
          const from = swipe.current;
          swipe.current = null;
          if (from !== null && Math.abs(e.clientX - from) > 44) show(beside(e.clientX < from ? 1 : -1));
        }}
        onPointerCancel={() => (swipe.current = null)}
      >
        <Show kind={at} live={bar} className={css.relic} />
        <div role="tablist" aria-label={t('themes')} aria-orientation="vertical" className={css.names}>
          {THEMES.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`theme-${id}`}
              data-theme={id}
              aria-selected={at === id}
              aria-controls="theme-panel"
              tabIndex={at === id ? 0 : -1}
              className={`${css.name} ${FACE[id]}`}
              onClick={() => show(id)}
              onKeyDown={(e) => {
                const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
                if (!step) return;
                e.preventDefault();
                show(beside(step));
                document.getElementById(`theme-${beside(step)}`)?.focus();
              }}
            >
              <Name text={t(`theme.${id}.name`)} />
            </button>
          ))}
        </div>

        <div id="theme-panel" role="tabpanel" aria-labelledby={`theme-${at}`} className={css.panel}>
          <p key={at} className={css.line}>
            {t(`theme.${at}.line`)}
          </p>
          <div className={css.acts}>
            {state.owned === at ? (
              <>
                <button type="button" disabled={busy} onClick={() => wear(state.look.theme === at ? 'ice' : at)} className={css.pill} data-quiet={state.look.theme === at || undefined}>
                  {state.look.theme === at ? t('backToIce') : t('wear')}
                </button>
                {state.look.theme === at ? (
                  <button type="button" onPointerEnter={warmPult} onClick={look} className={css.pill}>
                    {t('open')}
                  </button>
                ) : null}
              </>
            ) : state.owned ? (
              <p className={css.small}>{t('hasOther', { name: t(`theme.${state.owned}.name`) })}</p>
            ) : !open ? (
              <p className={css.small}>{t('closedTheme')}</p>
            ) : ball ? (
              <>
                {sure ? <p className={css.small}>{t('sure')}</p> : null}
                <button type="button" disabled={busy} onClick={() => (sure ? run(() => takeTheme(at)) : setSure(true))} className={css.pill}>
                  {sure ? t('yes') : t('take')}
                </button>
                {sure ? (
                  <button type="button" disabled={busy} onClick={() => setSure(false)} className={css.pill} data-quiet="">
                    {t('no')}
                  </button>
                ) : null}
              </>
            ) : (
              <p className={css.small}>{t('needBall')}</p>
            )}
          </div>
        </div>
      </section>

      {/* ── Бесплатно ───────────────────────────────────────────────────── */}
      <section className={css.free} data-night={(!own && night) || undefined}>
        <button
          type="button"
          aria-label={t(own ? 'toggle.flip' : 'toggle.try')}
          aria-pressed={night}
          className={css.lamp}
          onClick={flip}
        >
          <Show kind="lamp" live={lamp} className="h-full w-full" />
        </button>
        <div className={css.about}>
          <h2>{t('toggle.name')}</h2>
          <p>{state.look.toggle ? t('toggle.have') : t('toggle.line')}</p>
        </div>
        {state.look.toggle ? (
          <button type="button" onPointerEnter={warmPult} onClick={look} className={css.pill}>
            {t('open')}
          </button>
        ) : open ? (
          <button type="button" disabled={busy} onClick={() => run(takeToggle)} className={css.pill}>
            {t('toggle.take')}
          </button>
        ) : null}
      </section>

      <p role="status" className={error ? css.error : 'sr-only'}>
        {error}
      </p>
    </div>
  );
}

/** Название темы по буквам: двигаются они по правилам своей темы. Скобки — мельче. */
function Name({ text }: { text: string }) {
  const [, main, tail] = /^(.*?)\s*(\(.+\))?$/.exec(text) ?? [text, text];
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {main.split(' ').map((word, w) => (
          <span key={w} className={css.word}>
            {[...word].map((c, i) => (
              <i key={i} style={{ '--i': i, '--r': (((i * 7 + w * 5 + 3) * 0.618) % 1).toFixed(3), '--q': (((i * 11 + w * 3 + 1) * 0.382) % 1).toFixed(3) } as CSSProperties}>
                {c}
              </i>
            ))}{' '}
          </span>
        ))}
        {tail ? <small>{tail}</small> : null}
      </span>
    </>
  );
}

/** Столько сцене на то, чтобы начаться: дальше число показываем без неё. */
const PATIENCE = 6000;

/** Число набегает вместе с жидкостью: сколько в грифе налито, столько и написано. */
function Count({ value, live, still }: { value: number; live: RefObject<Live>; still: boolean }) {
  const format = useFormatter();
  const el = useRef<HTMLSpanElement>(null);
  const text = (n: number) => format.number(Math.round(n), { maximumFractionDigits: 0 });
  const write = useRef(text);
  useEffect(() => {
    write.current = text;
  });
  useEffect(() => {
    const node = el.current;
    const since = performance.now();
    if (!node || still) return;
    let raf = 0;
    const tick = (now: number) => {
      const { shown, level } = live.current;
      const part = level ? Math.max(0, shown) / level : 1;
      const done = Math.abs(1 - part) < 0.0002 || (shown < 0 && now - since > PATIENCE);
      node.textContent = write.current(done ? value : value * part);
      if (!done) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, live, still]);
  return (
    <>
      <span className="sr-only">{text(value)}</span>
      <span ref={el} aria-hidden="true" suppressHydrationWarning>
        {text(value)}
      </span>
    </>
  );
}
