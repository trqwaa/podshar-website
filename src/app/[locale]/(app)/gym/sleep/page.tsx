import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/routing';
import { GymHeader } from '@/components/gym/GymHeader';
import { PugFace } from '@/components/gym/PugFace';
import { SleepChart, SleepLog } from '@/components/gym/SleepLog';
import { dayKey, shiftDay } from '@/lib/calendar/scales';
import { sharedDayIndex } from '@/lib/day';
import { GymDoors } from '@/components/gym/GymDoors';
import { MoonIcon, TargetIcon } from '@/components/gym/icons';
import { gymContext, gymMood } from '@/lib/gym/context';
import { hoursOf, nightFace } from '@/lib/gym/critic';
import { fridgeOf, gymProfile, sleepRange, trainedOn } from '@/lib/gym/data';
import { DEFAULTS, sleepNormFor } from '@/lib/gym/norms';
import { resolveLocale } from '@/lib/locale';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: 'gym' });
  return { title: `${t('menu.sleep')} · ${t('title')}` };
}

/**
 * Сон: последняя ночь глазами мопса, две недели столбиками, запись ночи и
 * импорт файла. Внизу — честно, что с часами можно сделать сейчас и что потом.
 */
export default async function SleepPage({
  params,
  searchParams
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ who?: string; mood?: string }>;
}) {
  const locale = resolveLocale((await params).locale);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'gym' });
  const { session, members, member, mine } = await gymContext(query.who);

  const now = new Date();
  const today = dayKey(now);
  const id = member?.id ?? null;
  const whoQuery = member && !mine ? { who: member.handle } : {};
  const from = shiftDay(today, -13);
  const [profile, nights] = id ? await Promise.all([gymProfile(id, today), sleepRange(id, from, today)]) : [null, []];
  const age = profile?.age ?? DEFAULTS.age;
  const norm = sleepNormFor(age);
  const last = nights[0] ?? null;
  const fresh = last && last.night >= shiftDay(today, -1) ? last : null;
  const reaction = nightFace(fresh?.minutes ?? null, age, locale, sharedDayIndex(now));
  const week = nights.filter((n) => n.night > shiftDay(today, -7));
  const avg = week.length ? week.reduce((s, n) => s + n.minutes, 0) / week.length : null;
  const days = Array.from({ length: 14 }, (_, i) => shiftDay(today, i - 13));

  return (
    <div className="grid grid-cols-1 content-start gap-3 p-3 sm:gap-4 sm:p-4">
      <GymHeader
        title={t('sleep.title')}
        back={t('back')}
        path="/gym/sleep"
        members={members}
        memberId={id}
        selfId={session?.userId ?? null}
        labels={{
          who: t('who.label'),
          mine: t('who.mine'),
          avatar: t('avatar'),
          readOnly: !member ? t('who.guest') : mine ? null : t('sleep.readOnly')
        }}
      />

      <section className="block-card animate-rise-in grid grid-cols-1 gap-5 p-4 [animation-delay:60ms] sm:p-6 lg:grid-cols-[18rem,minmax(0,1fr)]">
        <aside className="flex flex-col items-center gap-2 text-center lg:border-r-2 lg:border-rule-soft lg:pr-5">
          <PugFace face={reaction.face} className="h-36 w-36" title={reaction.line} />
          <p className="rounded-[12px] border-2 border-ink px-3 py-2 text-sm font-semibold leading-snug text-ink">{reaction.line}</p>
          {/* Норма и среднее — две плитки с крупными числами, как норма еды
              (второй проход значками), а не две строки текста. Возраст, от
              которого считается норма, — в подсказке и для скринридера. */}
          <dl className="mt-1 grid w-full max-w-[16rem] grid-cols-2 gap-1 rounded-[14px] bg-sunk px-2 py-3">
            <div className="min-w-0" title={t('sleep.norm', { age, low: norm.low, high: norm.high })}>
              <dt className="flex items-center justify-center gap-1 text-[0.7rem] text-ink-muted">
                <TargetIcon className="h-3.5 w-3.5 shrink-0" />
                {t('sleep.normShort')}
              </dt>
              <dd className="text-base font-bold tabular-nums text-ink">
                <span className="sr-only">{t('sleep.norm', { age, low: norm.low, high: norm.high })}</span>
                <span aria-hidden>{t('sleep.hours', { hours: `${norm.low}–${norm.high}` })}</span>
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="flex items-center justify-center gap-1 text-[0.7rem] text-ink-muted">
                <MoonIcon className="h-3.5 w-3.5 shrink-0" />
                {t('sleep.avgShort')}
              </dt>
              <dd className={`text-base font-bold tabular-nums ${avg !== null && avg / 60 < norm.low ? 'text-loss' : 'text-ink'}`}>
                {avg !== null ? t('sleep.hours', { hours: hoursOf(avg, locale) }) : '—'}
              </dd>
            </div>
          </dl>
        </aside>
        <div className="flex min-w-0 flex-col gap-5">
          <div>
            <p className="ps-label mb-2">{t('sleep.week')}</p>
            <SleepChart nights={nights} days={days} norm={norm} locale={locale} />
          </div>
          <SleepLog nights={nights} today={today} editable={mine} />
        </div>
      </section>

      {/* Часы и загрузки — в настройках (1.55): здесь была стена текста о том,
          как подключать, а нужна она один раз в жизни. */}
      {mine ? (
        <Link href="/profile#connections" className="ps-press inline-flex items-center gap-2 justify-self-start rounded-full bg-sunk px-4 py-2 text-sm font-semibold lowercase text-ink transition-colors hover:bg-rule-soft">
          <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="4" y="4" width="8" height="8" rx="2" />
            <path d="M6 4V1.5h4V4M6 12v2.5h4V12M8 6.5V8l1 1" />
          </svg>
          {t('sleep.watch')}
        </Link>
      ) : null}
      <GymDoors
        trained={member ? await trainedOn(member.id, today) : null}
        food={member ? await fridgeOf(member.id, today) : []}
        current="sleep"
        query={whoQuery}
        mood={gymMood(query.mood, Date.now())}
        words={{
          title: t('doors.title'),
          rooms: {
            training: { label: t('menu.training'), hint: t('menuHint.training') },
            food: { label: t('menu.food'), hint: t('menuHint.food') },
            sleep: { label: t('menu.sleep'), hint: t('menuHint.sleep') }
          }
        }}
      />
    </div>
  );
}
