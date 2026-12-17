import { getTranslations } from 'next-intl/server';

import { Link, type Locale } from '@/i18n/routing';
import type { CinemaMember } from '@/lib/cinema/catalog';
import { posterUrl } from '@/lib/cinema/poster';
import type { ProfileView, TitleLine } from '@/lib/cinema/types';
import type { Slice } from '@/lib/cinema/taste';
import { FavouritePicker, Unwant } from './ProfileControls';
import { CriticAsk, CriticWant } from './CriticControls';
import { criticLines, criticOf } from '@/lib/cinema/critic';
import { modelConfigured } from '@/lib/assistant/model';
import { tmdbConfigured } from '@/lib/cinema/tmdb';
import { FindAndRate, RateButton } from './RateControls';
import { TitleOpener } from './TitleDialog';
import { TAB } from './styles';

/**
 * Профиль вкуса — левая вкладка кино. Серверный: разбивки считаются там же,
 * где лента, и в браузер уезжает готовая разметка, а не каталог.
 *
 * Профиль каждого видят все трое (`?who=<хендл>`), править — только свой,
 * как дневник зала: кнопки здесь рисуются только хозяину, а действия ещё раз
 * берут человека из сессии.
 */
export async function ProfilePane({
  view,
  members,
  locale
}: {
  view: ProfileView | null;
  members: CinemaMember[];
  locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: 'cinema' });
  if (!view) return <p className="mx-auto max-w-md px-6 py-16 text-center text-ink-muted">{t('profile.empty')}</p>;
  const { stats, mine } = view;
  const decimal = (n: number) => n.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  // Оценка целая — как есть; среднее по сезонам — с десятыми.
  const score = (n: number) => (Number.isInteger(n) ? String(n) : decimal(n));
  const region = new Intl.DisplayNames([locale], { type: 'region' });
  const language = new Intl.DisplayNames([locale], { type: 'language' });
  const named = (fn: (code: string) => string | undefined) => (code: string) => {
    try {
      return (fn(code) ?? code).toLowerCase();
    } catch {
      return code;
    }
  };
  const empty = stats.watched === 0 && view.want.length === 0 && view.liked.length === 0;
  const preview = (line: TitleLine) => ({ name: line.name, year: line.year, poster: line.poster });
  // «Оценить» у каждого тайтла — то же окно, что в ленте. Только хозяину.
  const rate = mine ? (line: TitleLine) => <RateButton id={line.id} preview={preview(line)} rated={line.rating !== null} /> : undefined;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5 sm:px-6 lg:px-8">
      {members.length > 1 ? (
        <nav aria-label={t('profile.whose')} className="-mx-1 flex gap-2 overflow-x-auto px-1 sm:gap-3">
          {members.map((m) => {
            const on = m.id === view.member.id;
            return (
              <Link
                key={m.id}
                href={{ pathname: '/cinema', query: { tab: 'profile', who: m.handle } }}
                aria-current={on ? 'page' : undefined}
                className={`${TAB} ${on ? 'bg-ink text-surface' : 'bg-sunk text-ink hover:bg-rule-soft'}`}
              >
                {m.displayName.toLowerCase()}
              </Link>
            );
          })}
        </nav>
      ) : null}

      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold lowercase tracking-tight">{view.member.name}</h1>
        <p className="text-sm text-ink-muted">
          {[
            t('profile.rated', { n: stats.rated }),
            stats.mean !== null ? t('profile.mean', { mean: decimal(stats.mean) }) : null,
            stats.want ? t('profile.want', { n: stats.want }) : null
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {!mine ? <p className="ps-label mt-1 normal-case">{t('profile.readOnly', { name: view.member.name })}</p> : null}
      </header>

      {/* Найти и оценить — то, ради чего профиль открывают после кино: «посмотрел
          зелёную милю, куда её поставить». Только хозяину. */}
      {mine ? <FindAndRate tmdb={tmdbConfigured()} /> : null}

      {empty ? (
        <p className="rounded-block bg-sunk px-4 py-6 text-center text-ink-muted">{mine ? t('profile.empty') : t('profile.emptyOther', { name: view.member.name })}</p>
      ) : null}

      <Critic memberId={view.member.id} name={view.member.name} mine={mine} locale={locale} />

      <section className="flex flex-col gap-2">
        <h2 className="ps-label">{t('profile.favourites')}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {(['movie', 'series'] as const).map((slot) => {
            const current = view.favourites[slot];
            return (
              <div key={slot} className="block-card flex items-center gap-3 p-3">
                {current ? (
                  <TitleOpener id={current.id} preview={{ name: current.name, year: current.year, poster: current.poster }} className="shrink-0">
                    <Thumb line={current} size="lg" />
                  </TitleOpener>
                ) : (
                  <Thumb line={current} size="lg" />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="ps-label">{t(slot === 'movie' ? 'profile.favMovie' : 'profile.favSeries')}</p>
                  <p className="line-clamp-2 font-semibold leading-tight">{current ? current.name : <span className="text-ink-faint">{t('profile.favEmpty')}</span>}</p>
                  {current?.year ? <p className="text-sm text-ink-muted">{current.year}</p> : null}
                  {mine ? <FavouritePicker slot={slot} current={current} choices={view.choices[slot]} /> : null}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* «Хочу глянуть» — сразу под любимым: сюда падает всё, что отмечено в
          ленте и у мопса, и это то, за чем в профиль приходят чаще всего. */}
      <section className="flex flex-col gap-2">
        <h2 className="ps-label">
          {t('profile.wantList')}
          {view.want.length ? <span className="ml-2 text-ink">{view.want.length}</span> : null}
        </h2>
        {view.want.length ? null : <p className="rounded-block border-2 border-dashed border-rule px-4 py-3 text-sm text-ink-muted">{mine ? t('profile.wantEmpty') : t('profile.wantEmptyOther')}</p>}
        <Shelf
          title=""
          lines={view.want}
          podshar={(avg) => t('profile.podshar', { avg: decimal(avg) })}
          action={
            mine
              ? (line) => (
                  <>
                    <RateButton id={line.id} preview={preview(line)} />
                    <Unwant id={line.id} />
                  </>
                )
              : undefined
          }
        />
      </section>

      {stats.types.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="ps-label">{t('profile.types')}</h2>
          <ul className="flex flex-wrap gap-2">
            {stats.types.map((s) => (
              <li key={s.key} className="rounded-full bg-sunk px-3 py-1.5 text-sm font-semibold lowercase">
                {t(`typeCount.${s.key}`, { n: s.count })}
                {s.avg !== null ? <span className="ml-1.5 font-normal text-ink-muted">{decimal(s.avg)}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {stats.rated ? (
        <section className="flex flex-col gap-2">
          <h2 className="ps-label">{t('profile.histogram')}</h2>
          <Histogram values={stats.histogram} />
        </section>
      ) : null}

      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <Bars title={t('profile.genres')} slices={stats.genres} label={(k) => (t.has(`genres.${k}`) ? t(`genres.${k}`) : k)} count={(n) => t('profile.count', { n })} decimal={decimal} />
        <Bars title={t('profile.decades')} slices={stats.decades} label={(k) => t('profile.decade', { decade: k })} count={(n) => t('profile.count', { n })} decimal={decimal} />
        <Bars title={t('profile.directors')} slices={stats.directors} label={(k) => k} count={(n) => t('profile.count', { n })} decimal={decimal} />
        <Bars title={t('profile.cast')} slices={stats.cast} label={(k) => k} count={(n) => t('profile.count', { n })} decimal={decimal} />
        <Bars title={t('profile.countries')} slices={stats.countries} label={named((c) => region.of(c))} count={(n) => t('profile.count', { n })} decimal={decimal} />
        <Bars title={t('profile.themes')} slices={stats.themes} label={(k) => k} count={(n) => t('profile.count', { n })} decimal={decimal} />
        <Bars title={t('profile.languages')} slices={stats.languages} label={named((c) => language.of(c))} count={(n) => t('profile.count', { n })} decimal={decimal} />
      </div>

      {view.agreement.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="ps-label">{t('profile.agreement')}</h2>
          <ul className="flex flex-col gap-1.5">
            {view.agreement.map((a) => (
              <li key={a.userId} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-semibold">
                  {a.percent !== null ? t('profile.agreementLine', { name: a.name.toLowerCase(), percent: a.percent }) : t('profile.agreementFew', { name: a.name.toLowerCase() })}
                </span>
                <span className="text-ink-muted">{t('profile.agreementCommon', { n: a.common })}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Shelf title={t('profile.best')} lines={view.best} rating={(n) => t('profile.theirs', { n: score(n) })} seasons={(n) => t('profile.bySeasons', { n })} podshar={(avg) => t('profile.podshar', { avg: decimal(avg) })} action={rate} />
      <Shelf title={t('profile.recent')} lines={view.recent} rating={(n) => t('profile.theirs', { n: score(n) })} seasons={(n) => t('profile.bySeasons', { n })} podshar={(avg) => t('profile.podshar', { avg: decimal(avg) })} action={rate} />
      <Shelf title={t('profile.liked')} lines={view.liked} podshar={(avg) => t('profile.podshar', { avg: decimal(avg) })} action={rate} />
    </div>
  );
}

function Thumb({ line, size: scale = 'md' }: { line: TitleLine | null; size?: 'md' | 'lg' }) {
  // Крупнее, чем было (NellleT, 17 декабря): постер читается, а название помещается.
  const big = scale === 'lg';
  const size = big ? 'h-32 w-[5.35rem]' : 'h-[6.6rem] w-[4.4rem]';
  const src = posterUrl(line?.poster, big ? 'w342' : 'w185');
  if (!line) return <span aria-hidden="true" className={`${size} shrink-0 rounded-[6px] border-2 border-dashed border-rule`} />;
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" decoding="async" className={`${size} shrink-0 rounded-[6px] bg-sunk object-cover`} />
  ) : (
    // Постера нет (TMDB ещё не дотянут) — обложка из названия, как в ленте,
    // а не одна буква: «The Dark Knight» должен читаться и без картинки.
    <span aria-hidden="true" className={`${size} flex shrink-0 flex-col justify-between overflow-hidden rounded-[6px] bg-ink p-1.5 text-surface`}>
      <span className={`line-clamp-4 break-words font-bold lowercase leading-[1.05] ${big ? 'text-[0.6875rem]' : 'text-[0.5625rem]'}`}>{line.name}</span>
      <span className="flex items-center justify-between text-[0.5rem] text-surface/60">
        {line.year ?? ''}
        <span className="h-1 w-1 rounded-full bg-reactor" />
      </span>
    </span>
  );
}

function Histogram({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex h-28 items-end gap-1.5">
      {values.map((v, k) => (
        <div key={k} className="flex flex-1 flex-col items-center gap-1">
          <span className="text-[0.6875rem] tabular-nums text-ink-muted">{v || ''}</span>
          <div className="w-full rounded-t-[4px] bg-ink" style={{ height: `${Math.max(v ? 4 : 1, (v / max) * 72)}px`, opacity: v ? 1 : 0.15 }} />
          <span className="text-xs font-semibold tabular-nums">{k + 1}</span>
        </div>
      ))}
    </div>
  );
}

function Bars({
  title,
  slices,
  label,
  count,
  decimal
}: {
  title: string;
  slices: Slice[];
  label: (key: string) => string;
  count: (n: number) => string;
  decimal: (n: number) => string;
}) {
  if (slices.length === 0) return null;
  const max = Math.max(...slices.map((s) => s.count));
  return (
    <section className="flex flex-col gap-2">
      <h2 className="ps-label">{title}</h2>
      <ul className="flex flex-col gap-1.5">
        {slices.map((s) => (
          <li key={s.key} className="flex flex-col gap-0.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate font-semibold">{label(s.key)}</span>
              <span className="shrink-0 tabular-nums text-ink-muted">
                {count(s.count)}
                {s.avg !== null ? ` · ${decimal(s.avg)}` : ''}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-sunk">
              <div className="h-full rounded-full bg-ink" style={{ width: `${(s.count / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Shelf({
  title,
  lines,
  rating,
  podshar,
  seasons,
  action
}: {
  title: string;
  lines: TitleLine[];
  rating?: (n: number) => string;
  podshar: (avg: number) => string;
  seasons?: (n: number) => string;
  action?: (line: TitleLine) => React.ReactNode;
}) {
  if (lines.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      {title ? <h2 className="ps-label">{title}</h2> : null}
      <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {lines.map((line) => (
          <li key={line.id} className="flex gap-3 rounded-block bg-surface p-2.5">
            {/* Нажатие на постер или название — окно фильма со всей инфой. */}
            <TitleOpener id={line.id} preview={{ name: line.name, year: line.year, poster: line.poster }} className="shrink-0">
              <Thumb line={line} />
            </TitleOpener>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <TitleOpener id={line.id} preview={{ name: line.name, year: line.year, poster: line.poster }}>
                <p className="line-clamp-2 font-semibold leading-tight">{line.name}</p>
                <p className="mt-0.5 text-sm leading-snug text-ink-muted">
                  {[
                    line.year,
                    rating && line.rating !== null ? rating(line.rating) : null,
                    seasons && line.seasons ? seasons(line.seasons) : null,
                    line.podshar !== null ? podshar(line.podshar) : null
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </TitleOpener>
              {action ? <div className="mt-auto flex flex-wrap gap-1.5 pt-1">{action(line)}</div> : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Мопс-критик (17 декабря 2026): разбор вкуса и советы «по вайбу». Модель —
 * только по кнопке хозяина профиля; остальные видят его последний разбор.
 */
async function Critic({ memberId, name, mine, locale }: { memberId: string; name: string; mine: boolean; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: 'cinema.critic' });
  const verdict = await criticOf(memberId, locale);
  const picks = verdict ? await criticLines(verdict, locale) : [];
  const when = verdict ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'Europe/Zurich' }).format(new Date(verdict.at)) : null;
  return (
    <section className="block-card flex flex-col gap-4 p-4 sm:p-6">
      <div className="flex items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/podshar-cinema.webp" alt="" width={80} height={80} className="h-16 w-16 shrink-0 rounded-full border-2 border-rule object-cover sm:h-20 sm:w-20" />
        <div className="min-w-0">
          <h2 className="text-xl font-semibold leading-tight sm:text-2xl">{t('title')}</h2>
          <p className="text-sm text-ink-muted">{verdict && when ? t('at', { date: when }) : mine ? t('empty') : t('emptyOther', { name })}</p>
        </div>
      </div>

      {verdict ? (
        <>
          <p className="text-[0.9375rem] leading-snug">{verdict.vibe}</p>
          {verdict.traits.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {verdict.traits.map((trait) => (
                <li key={trait} className="rounded-full bg-sunk px-3 py-1 text-sm font-semibold lowercase">
                  {trait}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-col gap-2">
            <h3 className="ps-label">{t('picks')}</h3>
            <ul className="grid gap-2 lg:grid-cols-2">
              {picks.map((p) => (
                <li key={p.id} className="flex gap-3 rounded-block bg-sunk p-2.5">
                  <TitleOpener id={p.id} preview={{ name: p.name, year: p.year, poster: p.poster }} className="shrink-0">
                    <CriticThumb poster={p.poster} name={p.name} />
                  </TitleOpener>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <TitleOpener id={p.id} preview={{ name: p.name, year: p.year, poster: p.poster }}>
                      <span className="font-semibold leading-tight">
                        {p.name}
                        {p.year ? <span className="ml-1.5 font-normal text-ink-muted">{p.year}</span> : null}
                      </span>
                    </TitleOpener>
                    <p className="text-sm leading-snug text-ink-muted">{p.hook}</p>
                    {mine ? (
                      <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                        <CriticWant id={p.id} />
                        <RateButton id={p.id} preview={{ name: p.name, year: p.year, poster: p.poster }} light />
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
          {verdict.wildcard ? (
            <div className="flex flex-col gap-1 rounded-block border-2 border-dashed border-rule p-3">
              <p className="ps-label">{t('wildcard')}</p>
              <p className="font-semibold">
                {verdict.wildcard.title}
                {verdict.wildcard.year ? <span className="ml-1.5 font-normal text-ink-muted">{verdict.wildcard.year}</span> : null}
              </p>
              <p className="text-sm leading-snug text-ink-muted">{verdict.wildcard.hook}</p>
              {mine ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <CriticWant title={verdict.wildcard.title} year={verdict.wildcard.year} />
                  <RateButton title={verdict.wildcard.title} year={verdict.wildcard.year} preview={{ name: verdict.wildcard.title, year: verdict.wildcard.year }} />
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {mine ? modelConfigured() ? <CriticAsk again={Boolean(verdict)} /> : <p className="text-sm text-ink-muted">{t('errors.noModel')}</p> : null}
    </section>
  );
}

function CriticThumb({ poster, name }: { poster: string | null; name: string }) {
  const src = posterUrl(poster, 'w154');
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" decoding="async" className="h-28 w-[4.7rem] shrink-0 rounded-[6px] bg-surface object-cover" />
  ) : (
    <span aria-hidden="true" className="flex h-28 w-[4.7rem] shrink-0 items-end rounded-[6px] bg-ink p-1.5 text-[0.5625rem] font-bold lowercase leading-tight text-surface">
      {name}
    </span>
  );
}
