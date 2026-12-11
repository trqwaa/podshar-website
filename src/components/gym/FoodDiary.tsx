'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from 'framer-motion';
import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@/i18n/routing';
import { addFood, hideRecent, moveFood, removeFood, removeFoods } from '@/lib/gym/actions';
import type { FoodView } from '@/lib/gym/data';
import { logMeal } from '@/lib/gym/food-actions';
import type { MealItem } from '@/lib/gym/food-estimate';
import { foodOf, macrosFor, recentKey, searchFoods, type Food } from '@/lib/gym/foods';
import type { Targets } from '@/lib/gym/norms';
import { FoodPhoto } from './FoodPhoto';
import { MicButton, type MicControl } from '../voice/MicButton';
import { useVoiceSend } from '../voice/VoiceProvider';
import { CheckIcon, PencilIcon, TrashIcon } from './icons';
import { MEAL_ICON, MEALS, MealSwitch, type Meal } from './MealSwitch';
import { BUTTON, CHIP, CHIP_OFF, ErrorLine, GHOST, INPUT, parseNumber, useGymAction } from './ui';

/**
 * Дневник питания: сверху — «что съел?», ниже — сколько набралось против нормы
 * и четыре приёма пищи.
 *
 * Главный путь — словами: «два яйца и тост с маслом», Enter — и мопс сам
 * раскладывает на продукты, берёт КБЖУ из справочника, таблиц или сайта
 * производителя и сразу записывает (`logMeal`). Решение владельца от 2 ноября
 * 2026: поиск по справочнику не находил половину того, что едят, а в зале
 * некогда выбирать из списка. Записанное отменяется одной кнопкой.
 *
 * Справочник остался: из него — недавнее в один тап и запасной выбор, когда
 * мопс не на связи. Своя еда с цифрами с упаковки — по ссылке. Упаковки со
 * штрихкодом — в кладовке (`Pantry.tsx`, 1.54), сканер переехал туда.
 */

/**
 * Норма дня — четыре клетки с крупными числами, как норма в целях (1.56) и
 * цифры на пачке в кладовке: съеденное крупно, норма мелко под ним, полоска
 * под клеткой. Было — четыре строки «ккал 0 / 3000» с полосками: та же
 * информация, но читалась абзацем.
 */
function Cell({ label, value, target, unit }: { label: string; value: number; target: number; unit: string }) {
  const share = target > 0 ? value / target : 0;
  const over = share > 1.08;
  return (
    <div className="flex min-w-0 flex-col items-center gap-0.5">
      <dt className="truncate text-[0.7rem] text-ink-muted">{label}</dt>
      <dd className={`text-base font-bold leading-tight tabular-nums sm:text-2xl ${over ? 'text-loss' : 'text-ink'}`}>{Math.round(value)}</dd>
      <dd className="text-[0.7rem] leading-tight tabular-nums text-ink-muted sm:text-xs">
        / {Math.round(target)}
        {unit ? ` ${unit}` : ''}
      </dd>
      <dd className="mt-1 block h-1.5 w-full max-w-[7rem] overflow-hidden rounded-full bg-surface">
        <span
          className={`block h-full rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none ${over ? 'bg-loss' : 'bg-accent'}`}
          style={{ width: `${Math.min(100, Math.round(share * 100))}%` }}
        />
      </dd>
    </div>
  );
}

function Bar({ label, value, target, unit, limit = false }: { label: string; value: number; target: number; unit: string; limit?: boolean }) {
  const share = target > 0 ? value / target : 0;
  // У норм перебор — это плохо выше 8%, у потолков (сахар, соль) — сразу.
  const over = share > (limit ? 1 : 1.08);
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="ps-label">{label}</span>
        <span className="tabular-nums text-ink">
          <span className={over ? 'font-bold text-loss' : 'font-semibold'}>{Math.round(value)}</span>
          <span className="text-ink-muted">
            {' '}
            / {Math.round(target)} {unit}
          </span>
        </span>
      </div>
      <span className="mt-1 block h-2 overflow-hidden rounded-full bg-sunk">
        <span
          className={`block h-full rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none ${over ? 'bg-loss' : 'bg-accent'}`}
          style={{ width: `${Math.min(100, Math.round(share * 100))}%` }}
        />
      </span>
    </div>
  );
}

/** Своя еда с цифрами с упаковки. */
function CustomForm({ day, meal, onDone }: { day: string; meal: Meal; onDone: () => void }) {
  const t = useTranslations('gym');
  const locale = useLocale() as Locale;
  const { run, pending, error } = useGymAction();
  return (
    <form
      className="flex flex-col gap-2 rounded-[12px] bg-sunk p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const num = (k: string) => parseNumber(String(data.get(k) ?? ''));
        const result = await run(addFood, {
          day,
          meal,
          locale,
          name: String(data.get('name') ?? ''),
          grams: num('grams'),
          kcal: num('kcal'),
          protein: num('protein'),
          fat: num('fat'),
          carbs: num('carbs'),
          fiber: num('fiber'),
          sugar: num('sugar'),
          satFat: num('satFat'),
          sodium: num('sodium')
        });
        if (result.ok) onDone();
      }}
    >
      <input name="name" required maxLength={80} autoFocus placeholder={t('food.name')} aria-label={t('food.name')} className={INPUT} />
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {(['grams', 'kcal', 'protein', 'fat', 'carbs', 'fiber', 'sugar', 'satFat', 'sodium'] as const).map((k) => (
          <label key={k} className="flex flex-col gap-1 text-[0.7rem] text-ink-muted">
            {k === 'sodium' ? `${t('food.sodium')}, ${t('food.mg')}` : t(`food.${k}`)}
            <input name={k} inputMode="decimal" required={k === 'kcal'} className={`${INPUT} w-full px-2`} />
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={BUTTON}>
          {t('food.add')}
        </button>
        <button type="button" className={GHOST} onClick={onDone}>
          {t('food.cancel')}
        </button>
      </div>
      <ErrorLine message={error} />
    </form>
  );
}

/** Продукт из справочника — граммы и запись. Запасной путь, когда мопс не отвечает. */
function Picked({ item, day, meal, onDone }: { item: Food; day: string; meal: Meal; onDone: () => void }) {
  const t = useTranslations('gym');
  const locale = useLocale() as Locale;
  const { run, pending, error } = useGymAction();
  const [grams, setGrams] = useState('');
  const amount = parseNumber(grams) ?? item.portion.grams;
  const preview = macrosFor(item, amount);
  return (
    <div className="flex flex-col gap-2 rounded-[12px] bg-sunk p-3">
      <span className="font-semibold text-ink">{item.name[locale]}</span>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-sm text-ink-muted">
          <input autoFocus value={grams} onChange={(e) => setGrams(e.target.value)} placeholder={String(item.portion.grams)} inputMode="decimal" aria-label={t('food.grams')} className={`${INPUT} w-24`} />
          {t('food.grams')}
        </label>
        {[0.5, 1, 2].map((k) => (
          <button key={k} type="button" onClick={() => setGrams(String(Math.round(item.portion.grams * k)))} className={`${CHIP} ${CHIP_OFF}`}>
            {t('food.portion', { n: k === 0.5 ? '½' : k, unit: t(`food.units.${item.portion.unit}`) })}
          </button>
        ))}
      </div>
      <p className="text-sm tabular-nums text-ink">
        {preview.kcal} {t('food.kcal')} · {t('food.protein')} {preview.protein} · {t('food.fat')} {preview.fat} · {t('food.carbs')} {preview.carbs}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending || amount <= 0}
          className={BUTTON}
          onClick={async () => {
            if ((await run(addFood, { day, meal, locale, food: item.id, grams: amount })).ok) onDone();
          }}
        >
          {t('food.add')}
        </button>
        <button type="button" className={GHOST} onClick={onDone}>
          {t('food.cancel')}
        </button>
      </div>
      <ErrorLine message={error} />
    </div>
  );
}

/**
 * Недавнее — в один тап. «Убрать лишнее» включает крестики, и чипы покачиваются,
 * как иконки айфона в режиме правки: тап — продукт ушёл из недавнего. Дневник
 * не трогается (`hideRecent`), съел снова — продукт вернётся сам.
 */
function RecentChips({ recent, day, meal, custom, onCustom }: { recent: FoodView[]; day: string; meal: Meal; custom: boolean; onCustom: () => void }) {
  const t = useTranslations('gym');
  const locale = useLocale() as Locale;
  const still = useReducedMotion();
  const { run, pending, error } = useGymAction();
  const [tidy, setTidy] = useState(false);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const shown = recent.filter((r) => !gone.has(recentKey(r)));
  const editing = tidy && shown.length > 0;
  const hide = (keys: string[], what: string[]) => {
    setGone((g) => new Set([...g, ...what]));
    void run(hideRecent, { keys });
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <AnimatePresence initial={false} mode="popLayout">
          {shown.map((r, n) => {
            const item = r.food ? foodOf(r.food) : undefined;
            const name = item ? item.name[locale] : r.name;
            return (
              <motion.span
                key={r.id}
                layout={!still}
                exit={still ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, scale: 0.6, transition: { duration: 0.18 } }}
                className="inline-flex"
              >
                {editing ? (
                  <button
                    type="button"
                    onClick={() => hide([recentKey(r)], [recentKey(r)])}
                    aria-label={t('food.tidyRemove', { name })}
                    className={`${CHIP} inline-flex animate-chip-wiggle items-center gap-1.5 bg-loss/10 text-loss hover:bg-loss/15`}
                    style={{ animationDelay: `${(n % 3) * -90}ms` }}
                  >
                    {name}
                    <span aria-hidden="true" className="text-base leading-none">
                      ×
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      void run(
                        addFood,
                        item
                          ? { day, meal, locale, food: item.id, grams: r.grams ?? item.portion.grams }
                          : { day, meal, locale, name: r.name, grams: r.grams, kcal: r.kcal, protein: r.protein, fat: r.fat, carbs: r.carbs }
                      )
                    }
                    className={`${CHIP} ${CHIP_OFF}`}
                  >
                    + {name}
                  </button>
                )}
              </motion.span>
            );
          })}
        </AnimatePresence>
        {editing ? (
          <>
            <button type="button" onClick={() => hide(['*'], shown.map(recentKey))} className={`${CHIP} inline-flex items-center gap-1.5 bg-loss/10 text-loss hover:bg-loss/15`}>
              <TrashIcon />
              {t('food.tidyAll')}
            </button>
            <button
              type="button"
              onClick={() => setTidy(false)}
              aria-label={t('food.tidyDone')}
              title={t('food.tidyDone')}
              className="ps-press grid h-9 w-9 place-items-center rounded-full bg-ink text-surface transition-opacity hover:opacity-90"
            >
              <CheckIcon className="h-5 w-5" />
            </button>
          </>
        ) : (
          <>
            {custom ? null : (
              <button type="button" onClick={onCustom} className="ps-label px-1 hover:text-ink hover:underline">
                {t('food.custom')}
              </button>
            )}
            {shown.length ? (
              <button
                type="button"
                onClick={() => setTidy(true)}
                aria-label={t('food.tidy')}
                title={t('food.tidy')}
                className="ps-press grid h-8 w-8 place-items-center rounded-full bg-sunk text-ink-muted transition-colors hover:bg-rule-soft hover:text-ink"
              >
                <PencilIcon />
              </button>
            ) : null}
          </>
        )}
      </div>
      <ErrorLine message={error} />
    </>
  );
}

type Saved = { ids: string[]; items: MealItem[]; meal: Meal; gone?: boolean };

/**
 * «Что съел?» — одно поле, Enter. Мопс считает и записывает в выбранный приём
 * пищи; под полем — что легло и «отменить».
 */
function QuickAdd({ day, initialMeal, recent }: { day: string; initialMeal: Meal; recent: FoodView[] }) {
  const t = useTranslations('gym');
  const locale = useLocale() as Locale;
  const still = useReducedMotion();
  const [meal, setMeal] = useState<Meal>(initialMeal);
  const [text, setText] = useState('');
  const [busy, start] = useTransition();
  const [saved, setSaved] = useState<Saved | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [micProblem, setMicProblem] = useState<string | null>(null);
  const [offline, setOffline] = useState<string | null>(null);
  const [extra, setExtra] = useState<'custom' | Food | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  // Голосом — как словами: отпустил микрофон, и сказанное в поле или сразу у мопса, по настройке в профиле.
  const voiceSend = useVoiceSend();
  const mic = useRef<MicControl | null>(null);
  const { run, pending, error } = useGymAction();
  const options = useMemo(() => (offline ? searchFoods(offline, locale, 6) : []), [offline, locale]);

  const say = (key: string) => (t.has(`errors.${key}`) ? t(`errors.${key}`) : t('errors.generic'));

  const send = (spoken?: string) => {
    const said = (spoken ?? text).trim();
    if (said.length < 2 || busy) return;
    mic.current?.abort();
    setProblem(null);
    setOffline(null);
    setSaved(null);
    start(async () => {
      const result = await logMeal({ text: said, day, meal, locale }).catch(() => ({ error: 'generic' }) as { error: string; ids?: undefined; items?: undefined });
      if (result.ids && result.items) {
        setSaved({ ids: result.ids, items: result.items, meal });
        setText('');
        return;
      }
      setProblem(result.error ?? 'generic');
      if (result.error === 'foodNoModel') setOffline(said);
    });
  };

  const kcal = saved ? Math.round(saved.items.reduce((s, i) => s + i.kcal, 0)) : 0;

  return (
    <section aria-label={t('food.quickTitle')} className="flex flex-col gap-3 rounded-[16px] border-2 border-ink p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-semibold lowercase text-ink">{t('food.quickTitle')}</h3>
        <FoodPhoto day={day} meal={meal} onDone={() => setSaved(null)} />
      </div>
      <MealSwitch
        meal={meal}
        onPick={(m) => {
          setMeal(m);
          field.current?.focus();
        }}
      />
      <form
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          ref={field}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={400}
          enterKeyHint="send"
          autoComplete="off"
          placeholder={t('food.quickPlaceholder')}
          aria-label={t('food.quickTitle')}
          className={`${INPUT} w-full rounded-full py-3 pl-4 pr-[5.75rem]`}
        />
        <MicButton
          control={mic}
          base={() => text}
          onText={setText}
          onError={setMicProblem}
          onDone={(said, heard) => {
            field.current?.focus();
            if (voiceSend && heard) send(said);
          }}
          className="absolute right-[3.05rem] top-1/2 h-9 w-9 -translate-y-1/2"
        />
        <button
          type="submit"
          disabled={busy || text.trim().length < 2}
          aria-label={t('food.quickSend')}
          className="ps-press absolute right-1.5 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-ink text-surface transition-opacity disabled:opacity-30"
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 8h10M9 4l4 4-4 4" />
          </svg>
        </button>
      </form>

      <AnimatePresence initial={false} mode="popLayout">
        {busy ? (
          <motion.p
            key="busy"
            role="status"
            initial={still ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex items-center gap-2 text-sm text-ink-muted"
          >
            <span className="flex gap-1" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-muted motion-reduce:animate-none" style={{ animationDelay: `${i * 120}ms` }} />
              ))}
            </span>
            {t('food.quickWorking')}
          </motion.p>
        ) : saved ? (
          <motion.div
            key={saved.ids.join()}
            role="status"
            initial={still ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={`flex flex-col gap-1 rounded-[12px] px-3 py-2 ${saved.gone ? 'bg-sunk' : 'bg-accent/10'}`}
          >
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm font-semibold text-ink">
                {saved.gone ? t('food.undone') : t('food.quickSaved', { meal: t(`food.meals.${saved.meal}`), kcal })}
              </p>
              {saved.gone ? null : (
                <button
                  type="button"
                  disabled={pending}
                  onClick={async () => {
                    if ((await run(removeFoods, { ids: saved.ids })).ok) setSaved({ ...saved, gone: true });
                  }}
                  className="ps-label shrink-0 hover:text-loss"
                >
                  {t('food.undo')}
                </button>
              )}
            </div>
            {saved.gone ? null : (
              <ul className="text-xs tabular-nums text-ink-muted">
                {saved.items.map((i, n) => (
                  <li key={n}>
                    {i.name} · {Math.round(i.grams)} {t('food.grams')} · {Math.round(i.kcal)} {t('food.kcal')}
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {problem ? (
        <p role="status" className="text-sm font-medium text-loss">
          {say(problem)}
        </p>
      ) : null}
      {micProblem ? (
        <p role="status" className="text-sm font-medium text-loss">
          {micProblem}
        </p>
      ) : null}
      <ErrorLine message={error} />

      {options.length ? (
        <ul className="flex flex-col divide-y divide-rule-soft">
          {options.map((f) => (
            <li key={f.id}>
              <button type="button" onClick={() => setExtra(f)} className="flex w-full items-baseline justify-between gap-3 py-2 text-left hover:text-accent">
                <span className="text-ink">{f.name[locale]}</span>
                <span className="shrink-0 text-xs tabular-nums text-ink-muted">
                  {f.per100.kcal} {t('food.kcal')} / 100 {t('food.grams')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {extra === 'custom' ? (
        <CustomForm day={day} meal={meal} onDone={() => setExtra(null)} />
      ) : extra ? (
        <Picked item={extra} day={day} meal={meal} onDone={() => setExtra(null)} />
      ) : null}

      {recent.length || !extra ? <RecentChips recent={recent} day={day} meal={meal} custom={Boolean(extra)} onCustom={() => setExtra('custom')} /> : null}
    </section>
  );
}


/** Ближе этого к краю экрана перетаскивание прокручивает страницу. */
const EDGE = 72;
/** Палец столько держит строку — и она поднимается. Раньше сдвинулся — это прокрутка. */
const HOLD_MS = 280;
/** Мышь сдвинулась на столько — это уже перенос, а не клик. */
const MOUSE_SLOP = 4;
const TOUCH_SLOP = 8;

type Grab = { id: number; touch: boolean; px: number; py: number; sy: number; cx: number; cy: number; frame: number; timer: number; live: boolean };

/**
 * Строка дневника. Своё перетаскивается в другой приём пищи за всю плашку
 * (просьба владельца, 26 ноября 2026: ручка сбоку была мелкой). Мышью перенос
 * начинается, когда курсор сдвинулся на пару пикселей, — клик остаётся
 * кликом. Пальцем — после короткого удержания: свайп без паузы — это
 * прокрутка страницы, а не перенос. Поднятая строка запрещает прокрутку
 * своим `touchmove` (не пассивным), иначе браузер забрал бы жест.
 *
 * Pointer events, а не HTML5 drag: тот на айфоне через раз. Позиция — motion
 * values, React за жестом не ре-рендерится; приём под пальцем ищется по
 * рамкам разделов (`targetAt`). У края экрана страница едет сама. С
 * клавиатуры — стрелки вверх и вниз на строке.
 */
function FoodRow({
  entry: e,
  meal,
  editable,
  soft,
  targetAt,
  onHover,
  onMove,
  onRemove
}: {
  entry: FoodView;
  meal: Meal;
  editable: boolean;
  /** Тащат другую строку — эта чуть размыта, чтобы взгляд держался на поднятой. */
  soft: boolean;
  targetAt: (clientY: number) => Meal | null;
  /** Куда сейчас тащат: `null` — отпустили. */
  onHover: (drag: { from: Meal; over: Meal | null } | null) => void;
  onMove: (to: Meal) => void;
  onRemove: () => void;
}) {
  const t = useTranslations('gym');
  const locale = useLocale() as Locale;
  const still = useReducedMotion();
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const scale = useMotionValue(1);
  const [held, setHeld] = useState(false);
  const self = useRef<HTMLLIElement | null>(null);
  const grab = useRef<Grab | null>(null);
  const item = e.food ? foodOf(e.food) : undefined;
  const name = item ? item.name[locale] : e.name;
  const spring = still ? { duration: 0 } : { type: 'spring' as const, stiffness: 600, damping: 40 };

  // Поднятая строка держит палец: без этого браузер на первом же сдвиге
  // начал бы прокрутку и прислал pointercancel. React вешает touchmove
  // пассивным, поэтому — руками.
  useEffect(() => {
    const el = self.current;
    if (!el || !editable) return;
    const hold = (ev: Event) => {
      if (grab.current?.live) ev.preventDefault();
    };
    const menu = (ev: Event) => {
      if (grab.current) ev.preventDefault();
    };
    el.addEventListener('touchmove', hold, { passive: false });
    el.addEventListener('contextmenu', menu);
    return () => {
      el.removeEventListener('touchmove', hold);
      el.removeEventListener('contextmenu', menu);
      const g = grab.current;
      if (g) {
        cancelAnimationFrame(g.frame);
        clearTimeout(g.timer);
      }
    };
  }, [editable]);

  const follow = () => {
    const g = grab.current;
    if (!g?.live) return;
    x.set(g.cx - g.px);
    y.set(g.cy - g.py + window.scrollY - g.sy);
    onHover({ from: meal, over: targetAt(g.cy) });
  };
  // Пока палец у края — страница едет, строка остаётся под пальцем.
  const tick = () => {
    const g = grab.current;
    if (!g?.live) return;
    const speed = g.cy < EDGE ? -(EDGE - g.cy) / 4 : g.cy > window.innerHeight - EDGE ? (g.cy - window.innerHeight + EDGE) / 4 : 0;
    if (speed) {
      window.scrollBy(0, speed);
      follow();
    }
    g.frame = requestAnimationFrame(tick);
  };
  const lift = () => {
    const g = grab.current;
    const el = self.current;
    if (!g || !el || g.live) return;
    g.live = true;
    try {
      el.setPointerCapture(g.id);
    } catch {
      // Палец уже ушёл — поднимать нечего.
      grab.current = null;
      return;
    }
    g.frame = requestAnimationFrame(tick);
    if (g.touch) navigator.vibrate?.(8);
    void animate(scale, 1.03, spring);
    setHeld(true);
    onHover({ from: meal, over: meal });
    follow();
  };
  const release = (drop: boolean) => {
    const g = grab.current;
    if (!g) return;
    grab.current = null;
    clearTimeout(g.timer);
    cancelAnimationFrame(g.frame);
    if (!g.live) return;
    setHeld(false);
    onHover(null);
    const to = drop ? targetAt(g.cy) : null;
    if (to && to !== meal) {
      onMove(to);
      return;
    }
    void animate(x, 0, spring);
    void animate(y, 0, spring);
    void animate(scale, 1, spring);
  };

  return (
    <motion.li
      ref={self}
      layout={!still && !held}
      initial={still ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      variants={{
        // Перенесённая строка гаснет там, куда её бросили; новая появляется в своём приёме.
        gone: (moved: Set<string>) =>
          moved.has(e.id) ? { opacity: 0, transition: { duration: still ? 0 : 0.12 } } : still ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, x: -12 }
      }}
      exit="gone"
      style={{ x, y, scale }}
      tabIndex={editable ? 0 : undefined}
      aria-label={editable ? t('food.move', { name }) : undefined}
      title={editable ? t('food.moveHint') : undefined}
      onPointerDown={
        editable
          ? (ev) => {
              if (ev.button !== 0 || (ev.target as Element).closest('button')) return;
              const touch = ev.pointerType === 'touch';
              grab.current = { id: ev.pointerId, touch, px: ev.clientX, py: ev.clientY, sy: window.scrollY, cx: ev.clientX, cy: ev.clientY, frame: 0, timer: 0, live: false };
              if (touch) grab.current.timer = window.setTimeout(lift, HOLD_MS);
              else ev.preventDefault();
            }
          : undefined
      }
      onPointerMove={(ev) => {
        const g = grab.current;
        if (!g || ev.pointerId !== g.id) return;
        g.cx = ev.clientX;
        g.cy = ev.clientY;
        if (g.live) return follow();
        const far = Math.hypot(g.cx - g.px, g.cy - g.py);
        if (!g.touch && far > MOUSE_SLOP) lift();
        else if (g.touch && far > TOUCH_SLOP) release(false);
      }}
      onPointerUp={() => release(true)}
      onPointerCancel={() => release(false)}
      onLostPointerCapture={() => release(true)}
      onKeyDown={(ev) => {
        if (ev.target !== ev.currentTarget) return;
        const step = ev.key === 'ArrowUp' ? -1 : ev.key === 'ArrowDown' ? 1 : 0;
        const to = MEALS[MEALS.indexOf(meal) + step];
        if (!step || !to) return;
        ev.preventDefault();
        onMove(to);
      }}
      className={`relative flex items-center justify-between gap-3 rounded-[10px] px-2 py-1.5 transition-[filter,background-color] duration-200 motion-reduce:transition-none ${
        editable ? `select-none [-webkit-touch-callout:none] ${held ? 'cursor-grabbing' : 'cursor-grab hover:bg-sunk'}` : ''
      } ${held ? 'z-20 bg-surface ring-2 ring-ink' : e.junk ? 'bg-loss/5' : ''} ${soft && !held ? 'blur-[1.5px]' : ''}`}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-ink">
          {name}
          {e.junk ? <span className="ml-1.5 text-xs font-bold text-loss">{t('food.junk')}</span> : null}
          {e.estimated ? (
            <span className="ml-1.5 text-xs text-ink-muted" title={t('food.estimated')}>
              ≈
            </span>
          ) : null}
        </p>
        <p className="text-xs tabular-nums text-ink-muted">
          {e.grams ? `${Math.round(e.grams)} ${t('food.grams')} · ` : ''}
          {t('food.protein')} {num.format(e.protein)} · {t('food.fat')} {num.format(e.fat)} · {t('food.carbs')} {num.format(e.carbs)}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <span className="text-sm font-semibold tabular-nums text-ink">{num.format(e.kcal)}</span>
        {editable ? (
          <button
            type="button"
            aria-label={t('food.remove')}
            onClick={onRemove}
            className="grid h-8 w-8 place-items-center rounded-full text-lg text-ink-faint transition-colors hover:bg-loss/10 hover:text-loss"
          >
            ×
          </button>
        ) : null}
      </div>
    </motion.li>
  );
}

export function FoodDiary({
  day,
  entries,
  targets,
  recent,
  editable,
  initialMeal
}: {
  day: string;
  entries: FoodView[];
  targets: Targets;
  recent: FoodView[];
  editable: boolean;
  /** Приём пищи по часам Цюриха — считает сервер, чтобы не разойтись при гидратации. */
  initialMeal: Meal;
}) {
  const t = useTranslations('gym');
  const locale = useLocale() as Locale;
  const { run, error } = useGymAction();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  // Перенесённое — сразу на новом месте, не дожидаясь ответа сервера.
  const [moved, setMoved] = useState<Map<string, Meal>>(new Map());
  const [drag, setDrag] = useState<{ from: Meal; over: Meal | null } | null>(null);
  const zones = useRef(new Map<Meal, HTMLElement>());
  const shown = entries.filter((e) => !hidden.has(e.id)).map((e) => (moved.has(e.id) ? { ...e, meal: moved.get(e.id)! } : e));
  const movedIds = useMemo(() => new Set(moved.keys()), [moved]);

  /** Приём пищи под пальцем — по рамкам разделов; между ними — ближайший. */
  const targetAt = (clientY: number): Meal | null => {
    let best: Meal | null = null;
    let gap = Infinity;
    for (const [meal, el] of zones.current) {
      const r = el.getBoundingClientRect();
      const d = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
      if (d < gap) [best, gap] = [meal, d];
    }
    return gap < 120 ? best : null;
  };
  const move = (id: string, to: Meal) => {
    setMoved((m) => new Map(m).set(id, to));
    void run(moveFood, { id, meal: to }).then((r) => {
      if (r.ok) return;
      setMoved((m) => {
        const next = new Map(m);
        next.delete(id);
        return next;
      });
    });
  };
  const sum = shown.reduce(
    (s, e) => ({
      kcal: s.kcal + e.kcal,
      protein: s.protein + e.protein,
      fat: s.fat + e.fat,
      carbs: s.carbs + e.carbs,
      fiber: s.fiber + (e.fiber ?? 0),
      sugar: s.sugar + (e.sugar ?? 0),
      satFat: s.satFat + (e.satFat ?? 0),
      sodium: s.sodium + (e.sodium ?? 0),
      cholesterol: s.cholesterol + (e.cholesterol ?? 0),
      potassium: s.potassium + (e.potassium ?? 0)
    }),
    { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0, sugar: 0, satFat: 0, sodium: 0, cholesterol: 0, potassium: 0 }
  );
  // Ориентиры, как у FatSecret и ВОЗ: клетчатка — 14 г на 1000 ккал, сахар и
  // насыщенные жиры — не больше 10% калорий, натрий — не больше 2300 мг,
  // холестерин — 300 мг, калий — 3500 мг.
  const extras = {
    fiber: Math.round((targets.kcal / 1000) * 14),
    sugar: Math.round((targets.kcal * 0.1) / 4),
    satFat: Math.round((targets.kcal * 0.1) / 9),
    sodium: 2300,
    cholesterol: 300,
    potassium: 3500
  };
  const left = targets.kcal - sum.kcal;
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  // Пока строку тащат, всё вокруг чуть размыто: резкими остаются поднятая
  // строка и заголовки приёмов — то, куда бросать.
  const soft = `transition-[filter] duration-200 motion-reduce:transition-none ${drag ? 'blur-[1.5px]' : ''}`;

  return (
    <div className="flex flex-col gap-5">
      {editable ? (
        <div className={soft}>
          <QuickAdd day={day} initialMeal={initialMeal} recent={recent} />
        </div>
      ) : null}

      <dl className={`grid grid-cols-4 gap-1 rounded-[14px] bg-sunk px-2 py-3 text-center ${soft}`}>
        <Cell label={t('food.kcal')} value={sum.kcal} target={targets.kcal} unit="" />
        <Cell label={t('food.protein')} value={sum.protein} target={targets.protein} unit={t('food.grams')} />
        <Cell label={t('food.fat')} value={sum.fat} target={targets.fat} unit={t('food.grams')} />
        <Cell label={t('food.carbs')} value={sum.carbs} target={targets.carbs} unit={t('food.grams')} />
      </dl>
      <p className={`-mt-3 text-center text-sm font-medium text-ink ${soft}`}>{left >= 0 ? t('food.left', { kcal: num.format(left) }) : t('food.over', { kcal: num.format(-left) })}</p>

      {MEALS.map((meal) => {
        const list = shown.filter((e) => e.meal === meal);
        const kcal = list.reduce((s, e) => s + e.kcal, 0);
        const Icon = MEAL_ICON[meal];
        const lit = drag !== null && drag.over === meal && drag.from !== meal;
        return (
          <section
            key={meal}
            ref={(el) => {
              if (el) zones.current.set(meal, el);
              else zones.current.delete(meal);
            }}
            className={`-mx-2 flex flex-col gap-1.5 rounded-[12px] px-2 pb-1 transition-colors ${lit ? 'bg-accent/10' : ''}`}
          >
            <header className={`flex items-center justify-between gap-2 border-b-2 pb-1 transition-colors ${lit ? 'border-accent' : 'border-rule-soft'}`}>
              <h3 className="flex items-center gap-2 font-semibold lowercase text-ink">
                <span className={`grid h-7 w-7 place-items-center rounded-full transition-colors ${lit ? 'bg-accent text-surface' : 'bg-sunk text-ink'}`}>
                  <Icon className="h-[1.05rem] w-[1.05rem]" />
                </span>
                {t(`food.meals.${meal}`)}
              </h3>
              <span className={`text-sm tabular-nums text-ink-muted ${soft}`}>
                {num.format(kcal)} {t('food.kcal')}
              </span>
            </header>
            {list.length === 0 ? <p className="text-sm text-ink-faint">{drag ? t('food.dropHere') : t('food.empty')}</p> : null}
            <ul className="flex flex-col gap-1">
              <AnimatePresence initial={false} custom={movedIds}>
                {list.map((e) => (
                  <FoodRow
                    key={e.id}
                    entry={e}
                    meal={meal}
                    editable={editable}
                    soft={drag !== null}
                    targetAt={targetAt}
                    onHover={setDrag}
                    onMove={(to) => move(e.id, to)}
                    onRemove={() => {
                      setHidden((h) => new Set(h).add(e.id));
                      void run(removeFood, { id: e.id });
                    }}
                  />
                ))}
              </AnimatePresence>
            </ul>
          </section>
        );
      })}

      <details className={`rounded-[12px] bg-sunk px-3 py-2 ${soft}`}>
        <summary className="ps-label cursor-pointer">{t('food.details')}</summary>
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
          <Bar label={t('food.fiber')} value={sum.fiber} target={extras.fiber} unit={t('food.grams')} />
          <Bar label={t('food.sugar')} value={sum.sugar} target={extras.sugar} unit={t('food.grams')} limit />
          <Bar label={t('food.satFat')} value={sum.satFat} target={extras.satFat} unit={t('food.grams')} limit />
          <Bar label={t('food.sodium')} value={sum.sodium} target={extras.sodium} unit={t('food.mg')} limit />
          <Bar label={t('food.cholesterol')} value={sum.cholesterol} target={extras.cholesterol} unit={t('food.mg')} limit />
          <Bar label={t('food.potassium')} value={sum.potassium} target={extras.potassium} unit={t('food.mg')} />
        </div>
      </details>

      <ErrorLine message={error} />
    </div>
  );
}
