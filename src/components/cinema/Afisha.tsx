'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/routing';

import { addFound, afishaNow, afishaToCalendar, editMark } from '@/lib/cinema/actions';
import { posterUrl } from '@/lib/cinema/poster';
import type { AfishaLine, AfishaReason, AfishaShow, AfishaView } from '@/lib/cinema/types';
import { useCinemaTab } from './CinemaApp';
import { BUTTON, CHIP, GHOST, GHOST_LIGHT, INPUT } from './styles';
import { TitleOpener } from './TitleDialog';

/**
 * Афиша — что идёт в Arena у Sihlcity и в blue Cinema Цюриха, для ирл-встреч
 * троих (NellleT, 17 декабря 2026).
 *
 * Всё отбирается **фильтрами** (второй заход, тот же день: «вообще фулл это
 * всё можно занести в фильтры»): поиск по названию здесь же, день (с
 * «выходными»), время, кинотеатр и зал blue, оригинал, формат и **подборка**
 * — «всё», «для тебя» (твой вкус и твоё «хочу»), «для нас троих» (вкус троих,
 * кто хочет, рейт подшара; `forMe`/`forUs` считает сервер). У фильма сеансы —
 * по датам строками, а не одним днём на всю вкладку; дальше трёх дней —
 * «ещё».
 *
 * Грузится, только когда вкладку открыли, действием после отрисовки
 * (`afishaNow`): снимок из базы, кинотеатры переснимаются после ответа. Сеанс
 * выбирается нажатием, клавиша `c` (или кнопка) кладёт его в общий календарь
 * со значком кино и остановкой кинотеатра. Билеты — ссылкой на сайт
 * кинотеатра.
 */

const ZONE = 'Europe/Zurich';
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE });
const HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', hourCycle: 'h23' });
const WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'short' });
const dayOf = (iso: string) => DAY.format(new Date(iso));
const hourOf = (iso: string) => Number(HOUR.format(new Date(iso)));
/** Порог подборки: столько очков `forMe`/`forUs` — уже «рекомендуемое». */
const PICK = 1.2;
/** Сколько дней у фильма видно сразу; остальные — по «ещё». */
const ROWS = 3;

type When = 'any' | 'today' | 'tomorrow' | 'weekend' | string;
type Time = 'any' | 'day' | 'evening' | 'late';
type Mode = 'all' | 'me' | 'us';
type Filters = { when: When; time: Time; chain: 'arena' | 'blue' | null; place: string | null; original: boolean; formats: string[]; mode: Mode };
const NONE: Filters = { when: 'any', time: 'any', chain: null, place: null, original: false, formats: [], mode: 'all' };
const FORMATS = ['IMAX', '4DX', '3D', 'Onyx'] as const;

type Picked = { line: AfishaLine; show: AfishaShow };

export function Afisha() {
  const t = useTranslations('cinema.afisha');
  const tf = useTranslations('cinema.feed');
  const tg = useTranslations('cinema.genres');
  const locale = useLocale();
  const router = useRouter();
  const { tab } = useCinemaTab();
  const [view, setView] = useState<AfishaView | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Filters>(NONE);
  const [panel, setPanel] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; day?: string } | null>(null);
  const [wants, setWants] = useState<Record<string, boolean>>({});
  const tries = useRef(0);
  const started = useRef(false);
  const again = useRef<() => void>(() => undefined);
  // «Сейчас» — один раз за показ вкладки: от него «сегодня» и прошедшие сеансы.
  const [now] = useState(() => Date.now());

  const load = useCallback(async () => {
    const res = await afishaNow({ locale }).catch(() => ({ error: 'failed' }) as { error: string; view?: AfishaView });
    if (!res.view) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setView(res.view);
    // Снимков ещё нет или они старые — кинотеатры переснимаются; спросить ещё раз.
    if (res.view.stale && tries.current < 6) {
      tries.current += 1;
      window.setTimeout(() => again.current(), res.view.films.length ? 12_000 : 5_000);
    }
  }, [locale]);

  useEffect(() => {
    again.current = () => void load();
  }, [load]);

  // Только когда вкладку открыли: остальным вкладкам кинотеатры не нужны.
  useEffect(() => {
    if (tab !== 'afisha' || started.current) return;
    started.current = true;
    void load();
  }, [tab, load]);

  const fmtDay = useMemo(() => new Intl.DateTimeFormat(locale, { timeZone: ZONE, weekday: 'short', day: 'numeric', month: 'short' }), [locale]);
  const fmtClock = useMemo(() => new Intl.DateTimeFormat(locale, { timeZone: ZONE, hour: '2-digit', minute: '2-digit' }), [locale]);
  const today = dayOf(new Date(now).toISOString());
  const tomorrow = dayOf(new Date(now + 86_400_000).toISOString());
  const dayLabel = useCallback(
    (d: string) => (d === today ? t('today') : d === tomorrow ? t('tomorrow') : fmtDay.format(new Date(`${d}T12:00:00Z`)).toLowerCase()),
    [today, tomorrow, fmtDay, t]
  );

  /** Дни, в которые вообще что-то идёт: для фильтра «когда». */
  const days = useMemo(() => {
    const all = new Set<string>();
    for (const f of view?.films ?? []) for (const s of f.shows) all.add(dayOf(s.at));
    return [...all].filter((d) => d >= today).sort().slice(0, 10);
  }, [view, today]);

  const films = useMemo(() => {
    if (!view) return [];
    const q = query.trim().toLowerCase().replace(/ё/g, 'е');
    const showOk = (s: AfishaShow) => {
      if (Date.parse(s.at) < now - 15 * 60_000) return false;
      const d = dayOf(s.at);
      const { when, time, chain, place, original, formats } = filters;
      if (when === 'today' && d !== today) return false;
      if (when === 'tomorrow' && d !== tomorrow) return false;
      if (when === 'weekend' && !/^(Sat|Sun)/.test(WEEKDAY.format(new Date(s.at)))) return false;
      if (/^\d{4}-\d{2}-\d{2}$/.test(when) && d !== when) return false;
      const h = hourOf(s.at);
      if (time === 'day' && h >= 17) return false;
      if (time === 'evening' && (h < 17 || h >= 21)) return false;
      if (time === 'late' && h < 21) return false;
      if (chain && s.chain !== chain) return false;
      if (place && s.cinema !== place) return false;
      if (original && !s.original) return false;
      if (formats.length && !formats.some((f) => s.extra?.includes(f))) return false;
      return true;
    };
    const list = view.films
      .filter((f) => !q || `${f.title} ${f.original ?? ''}`.toLowerCase().replace(/ё/g, 'е').includes(q))
      .map((f) => ({ ...f, shows: f.shows.filter(showOk) }))
      .filter((f) => f.shows.length)
      // Подборка — с порогом: «для тебя» — это заметно по вкусу или в «хочу», а не всё подряд с хорошим рейтингом.
      .filter((f) => filters.mode === 'all' || (filters.mode === 'me' ? f.forMe >= PICK : f.forUs >= PICK));
    const key = filters.mode === 'me' ? 'forMe' : 'forUs';
    return list.sort((a, b) => b[key] - a[key] || a.shows[0].at.localeCompare(b.shows[0].at));
  }, [view, query, filters, now, today, tomorrow]);

  const active = (Object.keys(NONE) as (keyof Filters)[]).filter((k) => k !== 'mode' && JSON.stringify(filters[k]) !== JSON.stringify(NONE[k])).length;
  const set = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPicked(null);
  };

  const add = useCallback(
    async (p: Picked) => {
      if (saving) return;
      setSaving(true);
      const res = await afishaToCalendar({ cinema: p.show.cinema, film: p.show.film, at: p.show.at }).catch(() => ({ error: 'failed' }) as { error: string; ok?: boolean; already?: boolean; day?: string });
      setSaving(false);
      const when = `${fmtDay.format(new Date(p.show.at))}, ${fmtClock.format(new Date(p.show.at))}`;
      if (res.error) setNotice({ text: t.has(`errors.${res.error}`) ? t(`errors.${res.error}`) : t('errors.failed') });
      else setNotice({ text: res.already ? t('already', { when }) : t('added', { when, title: p.line.title.toLowerCase() }), day: res.day });
    },
    [saving, fmtDay, fmtClock, t]
  );

  // `c` — выбранный сеанс в календарь; `с` — та же клавиша в русской раскладке. Esc — снять выбор.
  useEffect(() => {
    if (tab !== 'afisha') return;
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      if (picked && (e.key === 'c' || e.key === 'C' || e.key === 'с' || e.key === 'С')) {
        e.preventDefault();
        void add(picked);
      } else if (e.key === 'Escape') setPicked(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [tab, picked, add]);

  const want = async (line: AfishaLine) => {
    const on = !(wants[line.key] ?? line.mine.want);
    setWants((w) => ({ ...w, [line.key]: on }));
    let id = line.id;
    if (!id && line.tmdb) id = (await addFound({ tmdb: line.tmdb }).catch(() => ({}) as { id?: string })).id ?? null;
    const res = id ? await editMark({ id, action: on ? 'want' : 'unwant' }).catch(() => ({ error: 'failed' })) : { error: 'notFound' };
    if ('error' in res && res.error) setWants((w) => ({ ...w, [line.key]: !on }));
    else router.refresh();
  };

  const reason = (r: AfishaReason) => {
    const one = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 1 });
    switch (r.kind) {
      case 'mineWant':
        return t('reasons.mineWant');
      case 'want':
        return t('reasons.want', { names: r.names.join(', ').toLowerCase(), n: r.names.length });
      case 'podshar':
        return t('reasons.podshar', { avg: one(r.avg) });
      case 'rating':
        return t('reasons.rating', { rating: one(r.rating) });
      case 'new':
        return t('reasons.new');
      case 'soon':
        return t('reasons.soon', { day: fmtDay.format(new Date(`${r.day}T12:00:00Z`)) });
      case 'taste':
        return t('reasons.taste');
      case 'tasteUs':
        return t('reasons.tasteUs');
    }
  };

  if (!view) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
        <p className={failed ? 'text-ink-muted' : 'ps-label animate-pulse'}>{failed ? t('errors.failed') : t('loading')}</p>
        {failed ? (
          <button type="button" onClick={() => void load()} className={BUTTON}>
            {t('retry')}
          </button>
        ) : null}
      </div>
    );
  }

  const updated = view.fetchedAt ? `${fmtDay.format(new Date(view.fetchedAt))}, ${fmtClock.format(new Date(view.fetchedAt))}` : null;
  const chip = (on: boolean) => `ps-press ${CHIP} !px-3 !py-1.5 text-sm ${on ? 'bg-ink text-surface' : 'bg-sunk text-ink hover:bg-rule-soft'}`;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-5 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold lowercase tracking-tight">{t('title')}</h2>
        <p className="text-sm text-ink-muted">{t('lead')}</p>
      </header>

      {/* Поиск и подборка — сразу; остальные фильтры — по кнопке. */}
      <div data-no-swipe="" className="flex flex-col gap-2">
        <div className="flex gap-2">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('search')} aria-label={t('searchLabel')} enterKeyHint="search" className={INPUT} />
          <button type="button" aria-expanded={panel} onClick={() => setPanel((p) => !p)} className={`${active ? BUTTON : GHOST} shrink-0`}>
            {active ? t('filtersOn', { n: active }) : t('filters')}
          </button>
        </div>
        <div role="radiogroup" aria-label={t('mode')} className="flex flex-wrap gap-1.5">
          {(['all', 'us', 'me'] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={filters.mode === m} onClick={() => set({ mode: m })} className={chip(filters.mode === m)}>
              {t(`modes.${m}`)}
            </button>
          ))}
        </div>

        {panel ? (
          <div className="flex flex-col gap-3 rounded-block bg-sunk p-3 sm:p-4">
            <Group label={t('when')}>
              {(['any', 'today', 'tomorrow', 'weekend'] as const).map((w) => (
                <button key={w} type="button" aria-pressed={filters.when === w} onClick={() => set({ when: w })} className={chip(filters.when === w)}>
                  {w === 'any' ? t('anyDay') : w === 'weekend' ? t('weekend') : t(w)}
                </button>
              ))}
              {days
                .filter((d) => d !== today && d !== tomorrow)
                .map((d) => (
                  <button key={d} type="button" aria-pressed={filters.when === d} onClick={() => set({ when: d })} className={chip(filters.when === d)}>
                    {dayLabel(d)}
                  </button>
                ))}
            </Group>
            <Group label={t('time')}>
              {(['any', 'day', 'evening', 'late'] as const).map((v) => (
                <button key={v} type="button" aria-pressed={filters.time === v} onClick={() => set({ time: v })} className={chip(filters.time === v)}>
                  {t(`times.${v}`)}
                </button>
              ))}
            </Group>
            <Group label={t('where')}>
              {([null, 'arena', 'blue'] as const).map((c) => (
                <button key={c ?? 'all'} type="button" aria-pressed={filters.chain === c} onClick={() => set({ chain: c, place: null })} className={chip(filters.chain === c)}>
                  {c === null ? t('allCinemas') : c === 'arena' ? 'arena sihlcity' : 'blue cinema'}
                </button>
              ))}
              {/* Залы blue — одним списком, а не четырьмя кинотеатрами. */}
              {filters.chain === 'blue' ? (
                <select
                  value={filters.place ?? ''}
                  aria-label={t('placeLabel')}
                  onChange={(e) => set({ place: e.target.value || null })}
                  className={`${CHIP} cursor-pointer appearance-none bg-surface !py-1.5 pr-6 text-[1rem] text-ink sm:text-sm`}
                  style={{ backgroundImage: 'linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%)', backgroundPosition: 'right 10px center, right 6px center', backgroundSize: '4px 4px', backgroundRepeat: 'no-repeat' }}
                >
                  <option value="">{t('allPlaces')}</option>
                  {view.cinemas
                    .filter((c) => c.chain === 'blue')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name.toLowerCase()}
                      </option>
                    ))}
                </select>
              ) : null}
            </Group>
            <Group label={t('how')}>
              <button type="button" aria-pressed={filters.original} onClick={() => set({ original: !filters.original })} className={chip(filters.original)}>
                {t('original')}
              </button>
              {FORMATS.map((f) => {
                const on = filters.formats.includes(f);
                return (
                  <button key={f} type="button" aria-pressed={on} onClick={() => set({ formats: on ? filters.formats.filter((x) => x !== f) : [...filters.formats, f] })} className={chip(on)}>
                    {f.toLowerCase()}
                  </button>
                );
              })}
            </Group>
            {active ? (
              <button type="button" onClick={() => set({ ...NONE, mode: filters.mode })} className={`${GHOST_LIGHT} self-start !px-3 !py-1 text-xs`}>
                {t('reset')}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {films.length === 0 ? (
        <p className="rounded-block bg-sunk px-4 py-6 text-center text-ink-muted">{view.films.length ? t('nothing') : view.stale ? t('loading') : t('empty')}</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {films.map((line) => (
            <FilmTile
              key={line.key}
              line={line}
              wanted={wants[line.key] ?? line.mine.want}
              picked={picked?.line.key === line.key ? picked.show : null}
              saving={saving}
              dayLabel={dayLabel}
              clock={(iso) => fmtClock.format(new Date(iso))}
              whenOf={(iso) => `${fmtDay.format(new Date(iso))}, ${fmtClock.format(new Date(iso))}`}
              venue={!filters.place}
              reason={reason}
              genre={(g) => (tg.has(g) ? tg(g) : g)}
              minutes={(n) => tf('minutes', { n })}
              onPick={(show) => setPicked(show ? { line, show } : null)}
              onWant={() => void want(line)}
              onAdd={(show) => void add({ line, show })}
            />
          ))}
        </ul>
      )}

      <p className="ps-label normal-case text-ink-faint">{[t('source'), updated ? t('updated', { when: updated }) : null, t('keys')].filter(Boolean).join(' · ')}</p>

      {notice ? (
        <div role="status" className="fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-center gap-3 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-surface">
          <span>{notice.text}</span>
          {notice.day ? (
            <Link href={{ pathname: '/calendar', query: { v: 'day', d: notice.day } }} className="underline underline-offset-2">
              {t('openCalendar')}
            </Link>
          ) : null}
          <button type="button" aria-label={t('closeNotice')} onClick={() => setNotice(null)} className="text-surface/70">
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="ps-label">{label}</p>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

/**
 * Плитка фильма: постер и название (окно фильма по нажатию), почему он тут,
 * и сеансы по датам — строка на день, сеть и зал у каждого времени.
 */
function FilmTile({
  line,
  wanted,
  picked,
  saving,
  dayLabel,
  clock,
  whenOf,
  venue,
  reason,
  genre,
  minutes,
  onPick,
  onWant,
  onAdd
}: {
  line: AfishaLine;
  wanted: boolean;
  picked: AfishaShow | null;
  saving: boolean;
  dayLabel: (day: string) => string;
  clock: (iso: string) => string;
  whenOf: (iso: string) => string;
  /** Подписывать ли зал blue у времени: не надо, если зал уже выбран фильтром. */
  venue: boolean;
  reason: (r: AfishaReason) => string;
  genre: (key: string) => string;
  minutes: (n: number) => string;
  onPick: (show: AfishaShow | null) => void;
  onWant: () => void;
  onAdd: (show: AfishaShow) => void;
}) {
  const t = useTranslations('cinema.afisha');
  const [all, setAll] = useState(false);
  const src = posterUrl(line.poster, 'w185');
  const byDay = useMemo(() => {
    const map = new Map<string, AfishaShow[]>();
    for (const s of line.shows) map.set(dayOf(s.at), [...(map.get(dayOf(s.at)) ?? []), s]);
    return [...map.entries()];
  }, [line.shows]);
  const rows = all ? byDay : byDay.slice(0, ROWS);
  const preview = { name: line.title, poster: line.poster };

  return (
    <li className="block-card flex flex-col gap-3 p-3 sm:p-4">
      <div className="flex gap-3 sm:gap-4">
        {/* Постер и название — окно фильма со всей инфой. */}
        <TitleOpener id={line.id} tmdb={line.tmdb} preview={preview} className="shrink-0">
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="" loading="lazy" decoding="async" className="h-40 w-[6.7rem] rounded-[8px] bg-sunk object-cover sm:h-44 sm:w-[7.35rem]" />
          ) : (
            <span aria-hidden="true" className="flex h-40 w-[6.7rem] items-end overflow-hidden rounded-[8px] bg-ink p-2 text-xs font-bold lowercase leading-tight text-surface sm:h-44 sm:w-[7.35rem]">
              {line.title}
            </span>
          )}
        </TitleOpener>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <TitleOpener id={line.id} tmdb={line.tmdb} preview={preview}>
            <span className="block text-lg font-bold leading-tight">{line.title}</span>
            <span className="mt-0.5 block text-sm text-ink-muted">
              {[line.original, line.minutes ? minutes(line.minutes) : null, line.genres.slice(0, 2).map(genre).join(', ') || null].filter(Boolean).join(' · ')}
            </span>
          </TitleOpener>
          {line.reasons.length ? (
            <ul className="mt-0.5 flex flex-wrap gap-1">
              {line.reasons.map((r, k) => (
                <li key={k} className={`${CHIP} ${r.kind === 'mineWant' || r.kind === 'want' ? 'bg-ink text-surface' : 'bg-sunk text-ink'}`}>
                  {reason(r)}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-auto pt-1">
            <button type="button" onClick={onWant} disabled={!line.id && !line.tmdb} className={`${GHOST} !px-3 !py-1 text-xs`}>
              {wanted ? t('wanted') : t('want')}
            </button>
          </div>
        </div>
      </div>

      {/* Сеансы по датам: строка на день, у времени — сеть, зал, язык, формат. */}
      <div className="flex flex-col gap-2">
        {rows.map(([day, shows]) => (
          <div key={day} className="flex flex-col gap-1">
            <p className="ps-label">{dayLabel(day)}</p>
            <div className="flex flex-wrap gap-1.5">
              {shows.map((s) => {
                const on = picked?.at === s.at && picked.cinema === s.cinema && picked.film === s.film;
                const where = s.chain === 'blue' ? (venue ? s.cinemaName.toLowerCase() : null) : 'arena';
                return (
                  <button
                    key={`${s.cinema}${s.at}${s.screen}`}
                    type="button"
                    aria-pressed={on}
                    aria-label={t('showLabel', { title: line.title, when: whenOf(s.at), cinema: s.chain === 'blue' ? `blue Cinema ${s.cinemaName}` : s.cinemaName, lang: s.lang })}
                    onClick={() => onPick(on ? null : s)}
                    className={`ps-press flex flex-col items-start rounded-[10px] px-2.5 py-1.5 text-left leading-tight ${on ? 'bg-ink text-surface' : 'bg-sunk text-ink hover:bg-rule-soft'}`}
                  >
                    <span className="text-base font-bold tabular-nums">{clock(s.at)}</span>
                    <span className={`text-[0.6875rem] ${on ? 'text-surface/70' : 'text-ink-muted'}`}>{[where, s.lang, s.extra].filter(Boolean).join(' · ')}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {byDay.length > ROWS ? (
          <button type="button" onClick={() => setAll((v) => !v)} className={`${GHOST} self-start !px-3 !py-1 text-xs`}>
            {all ? t('less') : t('more', { n: byDay.length - ROWS })}
          </button>
        ) : null}
      </div>

      {picked ? (
        <div className="flex flex-wrap items-center gap-2 rounded-block bg-sunk p-2.5">
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-semibold">{whenOf(picked.at)}</span>
            <span className="text-ink-muted">{` · ${picked.chain === 'blue' ? 'blue cinema' : picked.cinemaName.toLowerCase()}, ${picked.screen.toLowerCase()}`}</span>
          </p>
          <a href={picked.url} target="_blank" rel="noopener noreferrer" className={`${GHOST_LIGHT} !px-3 !py-1 text-xs`}>
            {t('tickets')}
          </a>
          <button type="button" disabled={saving} onClick={() => onAdd(picked)} className={`${BUTTON} !px-3 !py-1.5 text-xs`}>
            {saving ? t('saving') : t('toCalendar')}
            <kbd className="ml-1.5 hidden rounded-[4px] bg-surface/20 px-1 font-sans text-[0.625rem] sm:inline">c</kbd>
          </button>
        </div>
      ) : null}
    </li>
  );
}
