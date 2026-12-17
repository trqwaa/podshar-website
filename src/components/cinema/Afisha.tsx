'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/routing';

import { addFound, afishaNow, afishaToCalendar, editMark } from '@/lib/cinema/actions';
import { posterUrl } from '@/lib/cinema/poster';
import type { AfishaLine, AfishaReason, AfishaShow, AfishaView } from '@/lib/cinema/types';
import { useCinemaTab } from './CinemaApp';
import { BUTTON, CHIP, GHOST, GHOST_LIGHT, TAB } from './styles';
import { TitleOpener } from './TitleDialog';

/**
 * Афиша — что идёт в Arena у Sihlcity и в blue Cinema Цюриха, для ирл-встреч
 * троих (NellleT, 17 декабря 2026). Наверху — интересное: что кто-то из своих
 * хочет глянуть, что оценили, что высоко у TMDB, свежие премьеры.
 *
 * Грузится, только когда вкладку открыли, действием после отрисовки
 * (`afishaNow`): снимок из базы, а кинотеатры переснимаются после ответа.
 * Пока снимков нет — спрашивает ещё раз через несколько секунд.
 *
 * Сеанс выбирается нажатием, и клавиша `c` (или кнопка) кладёт его в общий
 * календарь — со значком кино и остановкой кинотеатра. Билеты — ссылкой на
 * сайт кинотеатра: продаёт он, не мы.
 */

const ZONE = 'Europe/Zurich';
const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date(iso));

type Picked = { line: AfishaLine; show: AfishaShow };

export function Afisha() {
  const t = useTranslations('cinema.afisha');
  const tf = useTranslations('cinema.feed');
  const locale = useLocale();
  const router = useRouter();
  const { tab } = useCinemaTab();
  const [view, setView] = useState<AfishaView | null>(null);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  /** Сеть: Arena или blue — blue на экране одна, её залы — выпадающим списком. */
  const [chain, setChain] = useState<'arena' | 'blue' | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const [original, setOriginal] = useState(false);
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

  const days = useMemo(() => {
    const all = new Set<string>();
    for (const f of view?.films ?? []) for (const s of f.shows) all.add(dayOf(s.at));
    return [...all].filter((d) => d >= today).sort().slice(0, 10);
  }, [view, today]);
  const current = day && days.includes(day) ? day : (days[0] ?? null);

  const films = useMemo(() => {
    if (!view || !current) return [];
    return view.films
      .map((f) => ({
        ...f,
        shows: f.shows.filter((s) => dayOf(s.at) === current && Date.parse(s.at) > now - 15 * 60_000 && (!chain || s.chain === chain) && (!place || s.cinema === place) && (!original || s.original))
      }))
      .filter((f) => f.shows.length);
  }, [view, current, chain, place, original, now]);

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
    switch (r.kind) {
      case 'mineWant':
        return t('reasons.mineWant');
      case 'want':
        return t('reasons.want', { names: r.names.join(', ').toLowerCase(), n: r.names.length });
      case 'podshar':
        return t('reasons.podshar', { avg: r.avg.toLocaleString(locale, { maximumFractionDigits: 1 }) });
      case 'rating':
        return t('reasons.rating', { rating: r.rating.toLocaleString(locale, { maximumFractionDigits: 1 }) });
      case 'new':
        return t('reasons.new');
      case 'soon':
        return t('reasons.soon', { day: fmtDay.format(new Date(`${r.day}T12:00:00Z`)) });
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

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-5 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold lowercase tracking-tight">{t('title')}</h2>
        <p className="text-sm text-ink-muted">{t('lead')}</p>
      </header>

      {days.length ? (
        <nav aria-label={t('daysLabel')} data-no-swipe="" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {days.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={d === current}
              onClick={() => {
                setDay(d);
                setPicked(null);
              }}
              className={`${TAB} ${d === current ? 'bg-ink text-surface' : 'bg-sunk text-ink hover:bg-rule-soft'}`}
            >
              {d === today ? t('today') : d === tomorrow ? t('tomorrow') : fmtDay.format(new Date(`${d}T12:00:00Z`)).toLowerCase()}
            </button>
          ))}
        </nav>
      ) : null}

      <div data-no-swipe="" className="-mx-1 flex flex-wrap items-center gap-1.5 px-1">
        {([null, 'arena', 'blue'] as const).map((c) => (
          <button
            key={c ?? 'all'}
            type="button"
            aria-pressed={chain === c}
            onClick={() => {
              setChain(c);
              setPlace(null);
              setPicked(null);
            }}
            className={`ps-press ${CHIP} !px-3 !py-1.5 text-sm ${chain === c ? 'bg-ink text-surface' : 'bg-sunk text-ink hover:bg-rule-soft'}`}
          >
            {c === null ? t('allCinemas') : c === 'arena' ? 'arena sihlcity' : 'blue cinema'}
          </button>
        ))}
        {/* Залы blue — одним списком, а не четырьмя кинотеатрами. */}
        {chain === 'blue' ? (
          <select
            value={place ?? ''}
            aria-label={t('placeLabel')}
            onChange={(e) => {
              setPlace(e.target.value || null);
              setPicked(null);
            }}
            className={`${CHIP} cursor-pointer appearance-none !py-1.5 bg-sunk pr-6 text-[1rem] text-ink sm:text-sm`}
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
        <button
          type="button"
          aria-pressed={original}
          onClick={() => setOriginal((o) => !o)}
          className={`ps-press ${CHIP} !px-3 !py-1.5 text-sm ${original ? 'bg-ink text-surface' : 'bg-sunk text-ink hover:bg-rule-soft'}`}
        >
          {t('original')}
        </button>
      </div>

      {films.length === 0 ? (
        <p className="rounded-block bg-sunk px-4 py-6 text-center text-ink-muted">{view.films.length ? t('nothing') : view.stale ? t('loading') : t('empty')}</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {films.map((line) => {
            const src = posterUrl(line.poster, 'w154');
            // Сеансы — по сети: arena и blue; зал blue подписан у времени.
            const byCinema = new Map<string, AfishaShow[]>();
            for (const s of line.shows) {
              const label = s.chain === 'blue' ? 'blue cinema' : s.cinemaName;
              byCinema.set(label, [...(byCinema.get(label) ?? []), s]);
            }
            const wanted = wants[line.key] ?? line.mine.want;
            const mine = picked?.line.key === line.key ? picked : null;
            return (
              <li key={line.key} className="block-card flex flex-col gap-3 p-3 sm:p-4">
                <div className="flex gap-3 sm:gap-4">
                  {/* Постер и название — окно фильма со всей инфой. */}
                  <TitleOpener id={line.id} tmdb={line.tmdb} preview={{ name: line.title, poster: line.poster }} className="shrink-0">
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
                    <TitleOpener id={line.id} tmdb={line.tmdb} preview={{ name: line.title, poster: line.poster }}>
                      <span className="block text-lg font-bold leading-tight">{line.title}</span>
                      <span className="mt-0.5 block text-sm text-ink-muted">{[line.original, line.minutes ? tf('minutes', { n: line.minutes }) : null].filter(Boolean).join(' · ')}</span>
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
                      <button type="button" onClick={() => void want(line)} disabled={!line.id && !line.tmdb} className={`${GHOST} !px-3 !py-1 text-xs`}>
                        {wanted ? t('wanted') : t('want')}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  {[...byCinema.entries()].map(([name, shows]) => (
                    <div key={name} className="flex flex-col gap-1">
                      <p className="ps-label">{name.toLowerCase()}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {shows.map((s) => {
                          const on = mine?.show.at === s.at && mine.show.cinema === s.cinema && mine.show.film === s.film;
                          return (
                            <button
                              key={`${s.cinema}${s.at}${s.screen}`}
                              type="button"
                              aria-pressed={on}
                              aria-label={t('showLabel', { title: line.title, when: `${fmtDay.format(new Date(s.at))} ${fmtClock.format(new Date(s.at))}`, cinema: name, lang: s.lang })}
                              onClick={() => setPicked(on ? null : { line, show: s })}
                              className={`ps-press flex flex-col items-start rounded-[10px] px-2.5 py-1.5 text-left leading-tight ${on ? 'bg-ink text-surface' : 'bg-sunk text-ink hover:bg-rule-soft'}`}
                            >
                              <span className="text-base font-bold tabular-nums">{fmtClock.format(new Date(s.at))}</span>
                              <span className={`text-[0.6875rem] ${on ? 'text-surface/70' : 'text-ink-muted'}`}>
                                {[s.chain === 'blue' && !place ? s.cinemaName.toLowerCase() : null, s.lang, s.extra].filter(Boolean).join(' · ')}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {mine ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-block bg-sunk p-2.5">
                    <p className="min-w-0 flex-1 text-sm">
                      <span className="font-semibold">{`${fmtDay.format(new Date(mine.show.at))}, ${fmtClock.format(new Date(mine.show.at))}`}</span>
                      <span className="text-ink-muted">{` · ${mine.show.chain === 'blue' ? 'blue cinema' : mine.show.cinemaName.toLowerCase()}, ${mine.show.screen.toLowerCase()}`}</span>
                    </p>
                    <a href={mine.show.url} target="_blank" rel="noopener noreferrer" className={`${GHOST_LIGHT} !px-3 !py-1 text-xs`}>
                      {t('tickets')}
                    </a>
                    <button type="button" disabled={saving} onClick={() => void add(mine)} className={`${BUTTON} !px-3 !py-1.5 text-xs`}>
                      {saving ? t('saving') : t('toCalendar')}
                      <kbd className="ml-1.5 hidden rounded-[4px] bg-surface/20 px-1 font-sans text-[0.625rem] sm:inline">c</kbd>
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <p className="ps-label normal-case text-ink-faint">
        {[t('source'), updated ? t('updated', { when: updated }) : null, t('keys')].filter(Boolean).join(' · ')}
      </p>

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
