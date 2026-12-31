import { Suspense } from 'react';

import { getTranslations } from 'next-intl/server';

import { Greeting } from '@/components/Greeting';
import { MemberAvatar } from '@/components/profile/MemberAvatar';
import { LocalClock } from '@/components/LocalClock';
import { PHButton } from '@/components/PHButton';
import { PresenceBoard } from '@/components/Presence';
import { QuoteCookie } from '@/components/QuoteCookie';
import { NewsPending, NewsTile } from '@/components/NewsTile';
import { PersonButton } from '@/components/PersonPeek';
import { WeatherPending, WeatherTile } from '@/components/WeatherTile';
import { RecapTile } from '@/components/festive/RecapTile';
import { WinterYard, type YardWords } from '@/components/festive/WinterYard';
import { getCurrentMember } from '@/lib/session';
import { listPresence } from '@/lib/presence';
import { sharedDayIndex } from '@/lib/day';
import { captionOf } from '@/lib/epic';
import { RECAP_YEAR, isFestive, yearTurned } from '@/lib/festive';
import { resolveLocale } from '@/lib/locale';

/**
 * How many quotes each catalogue carries. Keep in step with `quotes` in the JSON.
 *
 * Two hundred and forty: one a day, so a line comes back round in eight months
 * rather than in a week. Eight was small enough that all three of them had read
 * the lot twice over, which is the one way a thought for the day can fail.
 * Must stay coprime with the greeting count — see `VARIANTS` in Greeting.
 */
const QUOTE_COUNT = 240;

/** Сколько фраз у мопса Деда Мороза в `festive.lines`. */
const YARD_LINES = 9;

/**
 * The homepage as a bento grid.
 *
 * Six columns. The greeting spans all of them; the reactor takes a wide block
 * that is three rows tall, and the three small blocks — the date, the news
 * and who you are — stack beside it to match its height. Under that, a row of
 * two unequal blocks: who is on the site, narrow, and the weather, wide, with
 * the number large on top and the next hours in a strip across the bottom.
 * The news scrolls inside its tile at a fixed height, so a long feed never
 * stretches the column beside the reactor. The quote runs full width at the
 * bottom. Deliberately varied block sizes — an even three-across row of equal
 * thirds reads as a table, not a bento.
 *
 * Three beside the reactor, not two. With two, the reactor's height was shared
 * out between the date and the profile, and both stood mostly empty: a label,
 * a value, and a hand's width of nothing under it. The news fills that column
 * with something that changes during the day — what is next in the calendar
 * and what the other two did — which a page opened several times a day needs
 * more than it needs the whitespace.
 *
 * Swapped on 20 October 2026, on the owner's word: the news went where the
 * weather stood, and the weather took the wide slot that had held a hard hat
 * and «скоро» since the trains tile moved to its own section.
 *
 * Row heights are `auto`, never `1fr`: letting a row absorb the viewport leaves
 * the small blocks cavernous, with a label stranded at the top and a value at
 * the bottom. The reactor sets the height and everything else agrees with it.
 */
export default async function HomePage({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const locale = resolveLocale((await params).locale);

  const [t, tQuote, tWeather, member, people] = await Promise.all([
    getTranslations('home'),
    getTranslations('quotes'),
    getTranslations('weather'),
    getCurrentMember(),
    listPresence()
  ]);

  const now = new Date();
  const fmt = (opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'Europe/Zurich' }).format(now);

  // One quote a day and one greeting a day, the same ones for all three of us,
  // rolling over at Zurich midnight. Both are seeded from the day rather than
  // drawn at random — `lib/day.ts` explains why that is not a stylistic choice.
  const day = sharedDayIndex(now);
  const quote = tQuote(String(day % QUOTE_COUNT));

  // Новогодняя неделя: двор с мопсом Дедом Морозом под реактором.
  const name = member.displayName.split(' ')[0];
  const festive = isFestive(now);
  const yard = festive ? await yardWords(locale, name, yearTurned(now)) : null;
  const tRecap = festive ? await getTranslations({ locale, namespace: 'recap.tile' }) : null;

  return (
    <div className="grid grid-cols-1 content-start gap-3 p-3 sm:gap-4 sm:p-4 md:grid-cols-6">
      {/* Greeting — full width, the only large type on the page */}
      <section className="block-card animate-rise-in flex flex-col justify-center gap-2 px-6 py-10 sm:px-10 sm:py-12 md:col-span-6">
        <p className="ps-label">{t('greetingLabel')}</p>
        <Greeting locale={locale} name={name} day={day} />
      </section>

      {/* «Итоги года» — тоже на неделю, строкой под приветствием. */}
      {tRecap ? (
        <RecapTile
          year={RECAP_YEAR}
          locale={locale}
          words={{
            label: tRecap('label', { year: String(RECAP_YEAR) }),
            title: tRecap('title'),
            go: tRecap('go'),
            wait: tRecap('wait'),
            failed: tRecap('failed')
          }}
          className="animate-rise-in [animation-delay:30ms] md:col-span-6"
        />
      ) : null}

      {/* The reactor — the dominant block, as tall as the three beside it.
          In the New Year week the yard stands on its floor: the padding below
          is the ground for the figures where the block is too narrow for them
          to stand beside the core. */}
      <section
        className={`block-card animate-rise-in relative flex items-center justify-center bg-sunk px-4 pt-10 [animation-delay:60ms] md:col-span-4 md:row-span-3 ${
          yard ? 'pb-52 sm:pb-60 xl:pb-24' : 'pb-10'
        }`}
      >
        <div className="relative z-10">
          <PHButton caption={captionOf(locale, day)} />
        </div>
        {yard ? <WinterYard words={yard} /> : null}
      </section>

      {/* The date, and your own clock beside it.

          The two are not the same kind of fact. The date is shared — it is
          rendered on the server in Zurich time so all three of us see the same
          day. The clock is yours, resolved in your browser, in your zone. */}
      <section className="block-card animate-rise-in flex flex-col gap-4 p-6 [animation-delay:120ms] md:col-span-2">
        <p className="ps-label">{t('today')}</p>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div>
            <p className="text-3xl font-semibold leading-tight text-ink">
              {fmt({ day: '2-digit', month: 'long' })}
            </p>
            <p className="mt-1 text-base font-medium text-ink-muted">
              {fmt({ weekday: 'long' })} &middot; {fmt({ year: 'numeric' })}
            </p>
          </div>
          <LocalClock />
        </div>
      </section>

      {/* News: what is next in the calendar and what the other two did. It
          streams in like the weather: the database answers fast, but the page
          does not wait even for that, and the placeholder holds the frame. */}
      <Suspense fallback={<NewsPending locale={locale} className="md:col-span-2" />}>
        <NewsTile locale={locale} className="md:col-span-2" />
      </Suspense>

      {/* Identity */}
      <section className="block-card animate-rise-in flex flex-col gap-4 p-6 [animation-delay:180ms] md:col-span-2">
        <p className="ps-label">{t('memberLabel')}</p>
        <PersonButton
          who={{ name: member.displayName, avatarPreset: member.avatarPreset ?? null, handle: member.handle }}
          className="flex items-center gap-3"
        >
          <MemberAvatar
            preset={member.avatarPreset}
            displayName={member.displayName}
            className="h-11 w-11"
          />
          <span className="block min-w-0">
            <span className="block truncate text-2xl font-semibold leading-tight text-ink">
              {member.displayName}
            </span>
            <span className="block truncate text-base text-ink-muted">@{member.handle}</span>
          </span>
        </PersonButton>
      </section>

      {/* Who is on the site. Read from the database here, so the first paint
          already knows; the heartbeat in the (app) layout keeps it current
          from then on. */}
      <PresenceBoard
        initial={people}
        me={member.handle}
        serverNow={now.getTime()}
        className="md:col-span-2"
      />

      {/* The weather, shared like the date — the sky over Zurich, not over
          whoever is looking. Its row is as tall as the taller of it and the
          presence list beside it, and the tile fills that height rather than
          leaving it empty. It streams in: the page does not wait for the
          provider, and
          the placeholder holds the same frame, so nothing below it moves when
          the answer lands. */}
      <Suspense
        fallback={
          <WeatherPending
            label={`${tWeather('label')} · ${tWeather('place')}`}
            className="md:col-span-4"
          />
        }
      >
        <WeatherTile locale={locale} className="md:col-span-4" />
      </Suspense>

      {/* Quote of the day. The one place on the page allowed to have a voice,
          and the only block you have to open before it will speak. */}
      <QuoteCookie
        label={t('quoteLabel')}
        quote={quote}
        hint={t('quoteHint')}
        reveal={t('quoteReveal')}
        day={day}
      />
    </div>
  );
}

/** Слова двора — готовыми строками: каталог праздника в браузер не ездит. */
async function yardWords(locale: string, name: string, turned: boolean): Promise<YardWords> {
  const t = await getTranslations({ locale, namespace: 'festive' });
  const lines = Array.from({ length: YARD_LINES }, (_, i) => t(`lines.${i}`));
  return {
    pug: t('pug'),
    snowOff: t('snowOff'),
    snowOn: t('snowOn'),
    saidOff: t('saidOff'),
    saidOn: t('saidOn'),
    lines: [turned ? t('year', { name }) : t('eve', { name }), ...lines]
  };
}
